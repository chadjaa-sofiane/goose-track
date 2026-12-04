import { RequestHandler } from 'express'
import { z } from 'zod'
import config from '@/configs/config'
import Task from '@/models/task'
import { deleteObjects } from '@/lib/storage'
import { attachmentParamsSchema } from './downloadAttachment'

export const deleteAttachmentSchema = attachmentParamsSchema

type Params = z.infer<typeof deleteAttachmentSchema>['params']

const fail = (
    res: Parameters<RequestHandler>[1],
    status: number,
    message: string
) =>
    res.status(status).json({ success: false, data: null, errors: { message } })

/**
 * DELETE /api/v1/tasks/:id/attachments/:attachmentId
 *
 * Removes the attachment from the task first (that is what the user sees),
 * then deletes the object from the bucket. A failed object delete is logged
 * but doesn't fail the request: the file is already unreachable through the
 * API, it's only an orphaned object.
 *
 * 200 → { success, data: removed attachment, errors: null }
 */
export const deleteAttachment: RequestHandler<Params> = async (req, res) => {
    const { id, attachmentId } = req.params

    let task
    try {
        // Returns the document *before* the update, so we still have the key.
        task = await Task.findOneAndUpdate(
            {
                _id: id,
                userId: req.user?._id,
                'attachments._id': attachmentId,
            },
            { $pull: { attachments: { _id: attachmentId } } },
            { new: false, projection: { attachments: 1 } }
        )
    } catch (error) {
        console.error('deleting attachment failed:', error)
        return fail(res, 500, 'Could not delete the attachment.')
    }

    const removed = task?.attachments.id(attachmentId)
    if (!removed) return fail(res, 404, 'attachment not found')

    const failed = await deleteObjects(
        [removed.key],
        config.storage.attachmentsBucket
    )
    if (failed.length) {
        console.error(`failed to delete attachment object "${removed.key}"`)
    }

    return res.status(200).json({ success: true, data: removed, errors: null })
}
