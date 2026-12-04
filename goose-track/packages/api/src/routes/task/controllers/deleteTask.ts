import Task from '@/models/task'
import config from '@/configs/config'
import { deleteObjects } from '@/lib/storage'
import { RequestHandler } from 'express'
import { z } from 'zod'
import { objectIdSchema } from '@/lib/objectId'

export const deleteTaskSchema = z.object({
    params: z.object({
        id: objectIdSchema,
    }),
})

type Params = z.infer<typeof deleteTaskSchema>['params']

export const deleteTask: RequestHandler<Params> = async (req, res) => {
    try {
        const userId = req.user?._id
        if (!userId) {
            return res
                .status(401)
                .json({
                    success: false,
                    data: null,
                    errors: { auth: 'unauthorized' },
                })
        }

        const deletedTask = await Task.findOneAndDelete({
            _id: req.params.id,
            userId,
        })

        if (!deletedTask) {
            return res
                .status(404)
                .json({
                    success: false,
                    data: null,
                    errors: { task: 'task not found' },
                })
        }

        // The task is gone, so its files are unreachable: remove them too.
        // Failures only leave orphaned objects, so they're logged, not fatal.
        const keys = deletedTask.attachments.map((attachment) => attachment.key)
        if (keys.length) {
            const failed = await deleteObjects(
                keys,
                config.storage.attachmentsBucket
            )
            if (failed.length) {
                console.error(
                    `failed to delete attachment objects of task ${deletedTask._id}:`,
                    failed
                )
            }
        }

        return res
            .status(200)
            .json({ success: true, data: deletedTask, errors: null })
    } catch (error) {
        return res
            .status(500)
            .json({ success: false, data: null, errors: error })
    }
}
