import { parseTime } from '@/lib/utils'
import type { priorites, TasksDate } from '@/redux/calendarSlice'
import ApiService, { type Response } from '.'
import type { TaskAttachment } from './attachmentsApi'
import { TASK_DESCRIPTION_MAX_LENGTH } from '@/lib/taskDescription'
import { isAxiosError } from 'axios'
import dayjs from 'dayjs'
import { z } from 'zod'

const timeRegex = /^([01][0-9]|2[0-3]):[0-5][0-9]$/

const validTimeRange = (start: string, end: string) => {
    const parsedStart = parseTime(start) // Use a time parsing library
    const parsedEnd = parseTime(end)
    return parsedEnd > parsedStart
}

const validTime = (value: string) => {
    if (!timeRegex.test(value)) {
        throw new Error('Invalid time format.')
    }
    return true
}

export const taskFormSchema = z
    .object({
        title: z
            .string()
            .min(5, 'the title should contain at least 5 letters')
            .max(100, 'this title is to long'),
        // Optional; trimmed like the server does, so the limit matches.
        description: z
            .string()
            .trim()
            .max(
                TASK_DESCRIPTION_MAX_LENGTH,
                `the description can be at most ${TASK_DESCRIPTION_MAX_LENGTH} characters long`
            )
            .optional(),
        start: z.string().refine(validTime),
        end: z.string().refine(validTime),
    })
    .refine((data) => validTimeRange(data.start, data.end), {
        message: 'End time cannot be before start time',
        path: ['start'],
    })

export type TaskFormFields = z.infer<typeof taskFormSchema> & {
    priority: (typeof priorites)[number]
}

export const uploadTaskSchema = z.intersection(
    taskFormSchema,
    z.object({
        priority: z.enum(['low', 'medium', 'high']),
        date: z.string().datetime(),
        container: z.string().optional(),
    })
)

export type UploadTaskFields = z.infer<typeof uploadTaskSchema>

/** The shape of a task document as returned by the API. */
export type PersistedTask = {
    /** Present on every task the API returns; optional for older cached data. */
    attachments?: TaskAttachment[]
    _id: string
    title: string
    /** '' when the task has none (older API responses may omit it). */
    description?: string
    start: string
    end: string
    priority: (typeof priorites)[number]
    date: string
    container: string
    userId: string
    createdAt: string
    updatedAt: string
}

type UploadTaskResponse = PersistedTask
type UpdateTaskResponse = PersistedTask
type DeleteTaskResponse = PersistedTask
type FetchTasksResponse = PersistedTask[]

export const isPersistedTaskId = (id: string) => /^[a-f0-9]{24}$/i.test(id)

/**
 * Builds the ISO string the API stores for a task on the given calendar day.
 * This is local midnight converted to UTC, and it is the single source of truth
 * for how the client serialises a calendar day, both when creating tasks and
 * when building date ranges to fetch them back.
 */
export const toTaskDateISO = ({ year, month, date }: TasksDate) =>
    new Date(year, month, date).toISOString()

/** Last millisecond (local time) of the given calendar day, as an ISO string. */
export const toTaskDateEndISO = ({ year, month, date }: TasksDate) =>
    new Date(year, month, date, 23, 59, 59, 999).toISOString()

export type TasksDateRange = { start: string; end: string }

/**
 * The date range covering everything the month view renders for a month,
 * including the leading/trailing days of the adjacent months that fill the grid.
 * Because the grid always starts on a Sunday and ends on a Saturday, this range
 * also covers every week the day view can show for a date inside that month.
 */
export const getVisibleMonthRange = (
    year: number,
    month: number
): TasksDateRange => {
    const monthStart = dayjs().year(year).month(month).startOf('month')
    const first = monthStart.startOf('week')
    const last = monthStart.endOf('month').endOf('week')
    return {
        start: toTaskDateISO({
            year: first.year(),
            month: first.month(),
            date: first.date(),
        }),
        end: toTaskDateEndISO({
            year: last.year(),
            month: last.month(),
            date: last.date(),
        }),
    }
}

export const fetchTasks = async (
    range: TasksDateRange
): Promise<Response<FetchTasksResponse>> => {
    const api = ApiService.getApiInstance('v1')
    try {
        const response = await api.get<Response<FetchTasksResponse>>(
            '/tasks',
            { params: range }
        )
        return response.data
    } catch (error) {
        if (isAxiosError(error) && error.response?.data) {
            return {
                success: false,
                data: null,
                errors: error.response.data.errors ?? null,
            }
        }
        return { success: false, data: null, errors: null }
    }
}

export const uploadTask = async (inputs: UploadTaskFields) => {
    const api = ApiService.getApiInstance('v1')
    const response = await api.post<Response<UploadTaskResponse>>(
        '/tasks',
        inputs
    )
    return response.data
}

export type UpdateTaskFields = Partial<UploadTaskFields>

export const updateTaskById = async (
    taskId: string,
    inputs: UpdateTaskFields
) => {
    const api = ApiService.getApiInstance('v1')
    const response = await api.patch<Response<UpdateTaskResponse>>(
        `/tasks/${taskId}`,
        inputs
    )
    return response.data
}

export const deleteTaskById = async (taskId: string) => {
    const api = ApiService.getApiInstance('v1')
    const response = await api.delete<Response<DeleteTaskResponse>>(
        `/tasks/${taskId}`
    )
    return response.data
}
