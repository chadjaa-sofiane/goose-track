import { RequestHandler } from 'express'
import { Types } from 'mongoose'
import { z } from 'zod'
import config from '@/configs/config'
import Task from '@/models/task'
import { objectIdSchema } from '@/lib/objectId'
import {
    ALLOWED_ATTACHMENT_EXTENSIONS,
    detectAttachmentType,
    isAllowedAttachmentName,
    sanitizeFileName,
} from '@/lib/attachmentType'
import { deleteObjects, putObject } from '@/lib/storage'
import uploadFile from '@/middlewares/uploadFile'

export const addAttachmentSchema = z.object({
    params: z.object({
        id: objectIdSchema,
    }),
})

type Params = z.infer<typeof addAttachmentSchema>['params']

const fail = (
    res: Parameters<RequestHandler>[1],
    status: number,
    message: string
) =>
    res.status(status).json({ success: false, data: null, errors: { message } })

const limitMessage = () =>
    `A task can have at most ${config.uploads.maxAttachmentsPerTask} attachments.`

/**
 * Runs *before* the multipart parser: 404 for tasks the user doesn't own and
 * 409 when the task is already full, so neither case makes us buffer up to
 * `maxAttachmentSizeBytes`. The real limit is enforced atomically on save.
 */
export const checkTaskAcceptsAttachment: RequestHandler<Params> = async (
    req,
    res,
    next
) => {
    try {
        const task = await Task.findOne({
            _id: req.params.id,
            userId: req.user?._id,
        }).select('attachments._id')

        if (!task) return fail(res, 404, 'task not found')
        if (task.attachments.length >= config.uploads.maxAttachmentsPerTask) {
            return fail(res, 409, limitMessage())
        }
        return next()
    } catch (error) {
        return next(error)
    }
}

/** multipart/form-data, single file in the `file` field. */
export const uploadAttachment = uploadFile({
    fieldName: 'file',
    maxSizeBytes: config.uploads.maxAttachmentSizeBytes,
    accept: (file) => isAllowedAttachmentName(file.originalname),
    unsupportedMessage: `Unsupported file type. Allowed: ${ALLOWED_ATTACHMENT_EXTENSIONS.map(
        (extension) => `.${extension}`
    ).join(', ')}`,
    label: 'File',
})

/**
 * POST /api/v1/tasks/:id/attachments  (multipart/form-data, field: `file`)
 *
 * Verifies the real content against the allowlist, stores the bytes in the
 * private attachments bucket, then records the attachment on the task. The
 * per-task limit is re-checked atomically in the same update; if the task is
 * gone or full by then, the uploaded object is removed again.
 *
 * 201 → { success, data: attachment, errors: null }
 */
export const addAttachment: RequestHandler<Params> = async (req, res) => {
    const file = req.file
    const userId = req.user?._id
    if (!file || !userId) return fail(res, 400, 'No file uploaded.')

    if (file.size === 0) return fail(res, 400, 'The file is empty.')

    // Never trust the declared type – check the bytes against the extension.
    const type = detectAttachmentType(file.originalname, file.buffer)
    if (!type) {
        return fail(
            res,
            415,
            'The file content does not match its type. Allowed: ' +
                ALLOWED_ATTACHMENT_EXTENSIONS.map((e) => `.${e}`).join(', ')
        )
    }

    const taskId = req.params.id
    const { attachmentsBucket } = config.storage
    const attachmentId = new Types.ObjectId()
    // No user-controlled text in the key; the display name lives in the DB.
    const key = `attachments/${userId}/${taskId}/${crypto.randomUUID()}.${
        type.extension
    }`

    try {
        await putObject({
            bucket: attachmentsBucket,
            key,
            body: file.buffer,
            contentType: type.mimeType,
        })
    } catch (error) {
        console.error('attachment upload failed:', error)
        return fail(
            res,
            502,
            'Could not store the file. Please try again in a moment.'
        )
    }

    // Removes the object we just stored when the DB side didn't work out.
    const discardUpload = async () => {
        const failed = await deleteObjects([key], attachmentsBucket)
        if (failed.length) {
            console.error(`failed to delete orphaned attachment "${key}"`)
        }
    }

    try {
        const max = config.uploads.maxAttachmentsPerTask
        const task = await Task.findOneAndUpdate(
            {
                _id: taskId,
                userId,
                // i.e. fewer than `max` attachments right now
                [`attachments.${max - 1}`]: { $exists: false },
            },
            {
                $push: {
                    attachments: {
                        _id: attachmentId,
                        key,
                        name: sanitizeFileName(
                            file.originalname,
                            type.extension
                        ),
                        size: file.size,
                        mimeType: type.mimeType,
                        uploadedAt: new Date(),
                    },
                },
            },
            { new: true }
        )

        if (!task) {
            await discardUpload()
            // Deleted meanwhile, or filled up by a concurrent upload?
            const stillExists = await Task.exists({ _id: taskId, userId })
            return stillExists
                ? fail(res, 409, limitMessage())
                : fail(res, 404, 'task not found')
        }

        return res.status(201).json({
            success: true,
            data: task.attachments.id(attachmentId),
            errors: null,
        })
    } catch (error) {
        await discardUpload()
        console.error('saving attachment failed:', error)
        return fail(res, 500, 'Could not save the attachment.')
    }
}
