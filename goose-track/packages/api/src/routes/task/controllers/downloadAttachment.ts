import { RequestHandler } from 'express'
import { pipeline } from 'node:stream/promises'
import { z } from 'zod'
import config from '@/configs/config'
import Task from '@/models/task'
import { objectIdSchema } from '@/lib/objectId'
import { getObjectStream, ObjectNotFoundError } from '@/lib/storage'
import { attachmentDisposition } from '@/lib/contentDisposition'

export const attachmentParamsSchema = z.object({
    params: z.object({
        id: objectIdSchema,
        attachmentId: objectIdSchema,
    }),
})

type Params = z.infer<typeof attachmentParamsSchema>['params']

const fail = (
    res: Parameters<RequestHandler>[1],
    status: number,
    message: string
) =>
    res.status(status).json({ success: false, data: null, errors: { message } })

/**
 * GET /api/v1/tasks/:id/attachments/:attachmentId
 *
 * Streams the file from the private bucket after checking that the task
 * belongs to the logged-in user. Always served as a download (never rendered
 * inline) with `nosniff` and a locked-down CSP, so even a file that slipped
 * through with misleading content can't execute in the app's origin.
 */
export const downloadAttachment: RequestHandler<Params> = async (req, res) => {
    const { id, attachmentId } = req.params

    let attachment
    try {
        const task = await Task.findOne(
            {
                _id: id,
                userId: req.user?._id,
                'attachments._id': attachmentId,
            },
            { 'attachments.$': 1 }
        )
        attachment = task?.attachments[0]
    } catch (error) {
        console.error('loading attachment failed:', error)
        return fail(res, 500, 'Could not load the attachment.')
    }
    if (!attachment) return fail(res, 404, 'attachment not found')

    let object
    try {
        object = await getObjectStream(
            attachment.key,
            config.storage.attachmentsBucket
        )
    } catch (error) {
        if (error instanceof ObjectNotFoundError) {
            console.error(
                `attachment ${attachmentId} is recorded but its object "${attachment.key}" is missing`
            )
            return fail(res, 404, 'The file is no longer available.')
        }
        console.error('reading attachment from storage failed:', error)
        return fail(
            res,
            502,
            'Could not read the file. Please try again in a moment.'
        )
    }

    res.setHeader('Content-Disposition', attachmentDisposition(attachment.name))
    res.setHeader(
        'Content-Type',
        // Text attachments were verified to be UTF-8 on upload.
        attachment.mimeType.startsWith('text/')
            ? `${attachment.mimeType}; charset=utf-8`
            : attachment.mimeType
    )
    res.setHeader(
        'Content-Length',
        String(object.contentLength ?? attachment.size)
    )
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox")
    res.setHeader('Cache-Control', 'private, no-store')
    res.status(200)

    try {
        await pipeline(object.body, res)
    } catch (error) {
        // Usually the client aborting the download; the response is already
        // (partly) sent, so there is nothing left to answer.
        console.warn(`attachment ${attachmentId} download interrupted:`, error)
    }
}
