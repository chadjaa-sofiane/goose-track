import Task from '@/models/task'
import { Request, RequestHandler } from 'express'
import { z } from 'zod'

export const getTasksSchema = z.object({
    query: z
        .object({
            start: z
                .string({ required_error: 'start date is required' })
                .datetime('invalid start date, expected an ISO 8601 datetime'),
            end: z
                .string({ required_error: 'end date is required' })
                .datetime('invalid end date, expected an ISO 8601 datetime'),
        })
        .refine((data) => new Date(data.end) >= new Date(data.start), {
            message: 'end date cannot be before start date',
            path: ['end'],
        }),
})

type Query = z.infer<typeof getTasksSchema>['query']

export const getTasks: RequestHandler = async (
    req: Request<unknown, unknown, unknown, Query>,
    res
) => {
    try {
        const userId = req.user?._id
        if (!userId) {
            return res.status(401).json({
                success: false,
                data: null,
                errors: { auth: 'unauthorized' },
            })
        }

        const { start, end } = req.query

        const tasks = await Task.find({
            userId,
            date: {
                $gte: new Date(start),
                $lte: new Date(end),
            },
        }).sort({ date: 1, start: 1, createdAt: 1 })

        return res.status(200).json({
            success: true,
            data: tasks,
            errors: null,
        })
    } catch (error) {
        return res
            .status(500)
            .json({ success: false, data: null, errors: error })
    }
}
