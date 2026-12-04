import { PayloadAction, createAsyncThunk, createSlice } from '@reduxjs/toolkit'
import dayjs from 'dayjs'
import type { TaskAttachment } from '@/api/attachmentsApi'
import {
    fetchTasks,
    getVisibleMonthRange,
    isPersistedTaskId,
    type PersistedTask,
    type TaskFormFields,
} from '@/api/calendarApi'
import { arrayMove } from '@dnd-kit/sortable'
import { logoutAsync } from './authSlice'

export const DISPLAY = ['month', 'day'] as const
export type Display = (typeof DISPLAY)[number]
export const WEEK_DAYS = [
    'SUN',
    'MON',
    'TUE',
    'WED',
    'THU',
    'FRI',
    'SAT',
] as const

export const priorites = ['low', 'medium', 'high'] as const

export type TasksDate = {
    year: number
    month: number
    date: number
}

export type Task = {
    id: string
    createdAt: string
    userId: string
    title: string
    /** Optional longer text; '' when the task has none. */
    description: string
    start: string
    end: string
    // status?: number
    // date: string
    priority: (typeof priorites)[number]
    /** Files attached to the task; only the attachment endpoints change them. */
    attachments: TaskAttachment[]
}

export type Container = {
    id: string
    title: string
    createdAt: string
    tasks: Task[]
}

/** containers[year][month][date] -> the task containers of that calendar day */
export type Containers = Record<
    string,
    Record<string, Record<string, Container[]>>
>

export type TasksFetchStatus = 'loading' | 'succeeded' | 'failed'

interface CalendarState {
    month: number
    year: number
    date: number
    currentMonth: number
    currentYear: number
    display: Display
    containers: Containers
    /** fetch status of every month's tasks, keyed by getMonthKey(year, month) */
    tasksStatus: Record<string, TasksFetchStatus>
}

const initialState: CalendarState = {
    month: dayjs().month(),
    year: dayjs().year(),
    date: dayjs().date(),
    currentMonth: dayjs().month(),
    currentYear: dayjs().year(),
    display: 'month',
    containers: {},
    tasksStatus: {},
}

export const getMonthKey = (year: number, month: number) => `${year}-${month}`

/**
 * Fetches the logged-in user's tasks for everything visible in the month grid
 * of the given month and merges them into the calendar state.
 * A month is only fetched once per session: later visits are served from the
 * store, which the optimistic create/update/delete reducers keep in sync.
 */
export const fetchTasksForMonthAsync = createAsyncThunk(
    'calendar/fetchTasksForMonth',
    async ({ year, month }: { year: number; month: number }) => {
        return await fetchTasks(getVisibleMonthRange(year, month))
    },
    {
        condition: ({ year, month }, { getState }) => {
            const { calendar } = getState() as { calendar: CalendarState }
            const status = calendar.tasksStatus[getMonthKey(year, month)]
            return status !== 'loading' && status !== 'succeeded'
        },
    }
)

/** Default container order; any other container title is sorted after these, alphabetically. */
const DEFAULT_CONTAINER_ORDER = ['to do list', 'progress list', 'done list']

const compareContainerTitles = (a: string, b: string) => {
    const indexA = DEFAULT_CONTAINER_ORDER.indexOf(a.toLowerCase())
    const indexB = DEFAULT_CONTAINER_ORDER.indexOf(b.toLowerCase())
    if (indexA !== -1 || indexB !== -1) {
        if (indexA === -1) return 1
        if (indexB === -1) return -1
        return indexA - indexB
    }
    return a.localeCompare(b)
}

const toTask = (task: PersistedTask): Task => ({
    id: task._id,
    createdAt: task.createdAt,
    userId: task.userId,
    title: task.title,
    description: task.description ?? '',
    start: task.start,
    end: task.end,
    priority: task.priority,
    attachments: task.attachments ?? [],
})

/**
 * Groups the tasks returned by the API by calendar day (in local time, the
 * same way the client builds task dates) and then by their `container` field,
 * producing the containers[year][month][date] structure used by the calendar.
 */
export const groupTasksByDateAndContainer = (
    tasks: PersistedTask[]
): Containers => {
    const grouped: Containers = {}

    for (const task of tasks) {
        const taskDate = new Date(task.date)
        const year = taskDate.getFullYear()
        const month = taskDate.getMonth()
        const date = taskDate.getDate()
        const title = task.container || DEFAULT_CONTAINER_ORDER[0]

        grouped[year] = grouped[year] || {}
        grouped[year][month] = grouped[year][month] || {}
        const dayContainers = (grouped[year][month][date] =
            grouped[year][month][date] || [])

        let container = dayContainers.find(
            (c) => c.title.toLowerCase() === title.toLowerCase()
        )
        if (!container) {
            container = {
                id: generateTemporaryId(),
                title,
                createdAt: task.createdAt,
                tasks: [],
            }
            dayContainers.push(container)
        }
        container.tasks.push(toTask(task))
    }

    for (const months of Object.values(grouped)) {
        for (const days of Object.values(months)) {
            for (const dayContainers of Object.values(days)) {
                dayContainers.sort((a, b) =>
                    compareContainerTitles(a.title, b.title)
                )
            }
        }
    }

    return grouped
}

/**
 * Merges the containers of a single day that came from the server into the
 * existing containers of that day. Server data is authoritative for persisted
 * tasks; tasks that only exist locally (temporary ids of in-flight creations)
 * and locally created containers are preserved.
 */
const mergeDayContainers = (
    existing: Container[] | undefined,
    fromServer: Container[]
): Container[] => {
    if (!existing || existing.length === 0) return fromServer

    const merged = existing.map((container) => ({
        ...container,
        tasks: container.tasks.filter((task) => !isPersistedTaskId(task.id)),
    }))

    for (const serverContainer of fromServer) {
        const target = merged.find(
            (c) => c.title.toLowerCase() === serverContainer.title.toLowerCase()
        )
        if (target) {
            target.tasks = [...serverContainer.tasks, ...target.tasks]
        } else {
            merged.push(serverContainer)
        }
    }

    return merged
}

const changeMonth = (month: number, year: number, increment: number) => {
    const date = dayjs().month(month).year(year).add(increment, 'month')
    return {
        year: date.year(),
        month: date.month(),
    }
}

export type TaskFormReducerPayload = TaskFormFields & {
    container: string
    date: TasksDate
}

export type TaskForDatePayload = TaskFormFields & {
    date: TasksDate
    containerTitle?: string
}

export type CreateContainerPayload = {
    date: TasksDate
    title: string
    prevContainerId: string
}

const changeDate = (
    month: number,
    year: number,
    date: number,
    increment: number
) => {
    const newDate = dayjs()
        .month(month)
        .year(year)
        .date(date)
        .add(increment, 'day')
    return {
        year: newDate.year(),
        month: newDate.month(),
        date: newDate.date(),
    }
}

const calendarSlice = createSlice({
    name: 'calendar',
    initialState,
    reducers: {
        nextMonth: (state) => {
            const { month, year } = changeMonth(state.month, state.year, 1)
            state.month = month
            state.year = year
        },
        prevMonth: (state) => {
            const { month, year } = changeMonth(state.month, state.year, -1)

            if (state.currentYear >= year || state.currentMonth >= month) {
                state.month = month
                state.year = year
            }
        },
        setDisplay: (state, action: PayloadAction<Display>) => {
            if (!action.payload || !DISPLAY.includes(action.payload)) return
            state.display = action.payload
        },
        nextWeek: (state) => {
            const { month, year, date } = changeDate(
                state.month,
                state.year,
                state.date,
                7
            )
            state.date = date
            state.month = month
            state.year = year
        },
        prevWeek: (state) => {
            const { month, year, date } = changeDate(
                state.month,
                state.year,
                state.date,
                -7
            )
            state.date = date
            state.month = month
            state.year = year
        },
        setDate: (
            state,
            action: PayloadAction<{ year: number; month: number; date: number }>
        ) => {
            state.year = action.payload.year
            state.month = action.payload.month
            state.date = action.payload.date
        },
        markTask: (
            state,
            action: PayloadAction<{
                date: TasksDate
                container: string
                id: string
            }>
        ) => {
            const { container: targetContainerId, date, id } = action.payload
            const containers =
                state.containers[date.year][date.month][date.date]

            const targetContainer = containers.find(
                (c) => c.id === targetContainerId
            )
            if (!targetContainer) return
            for (const container of containers) {
                if (container.id !== targetContainerId) {
                    const task = container.tasks.find((task) => task.id === id)
                    if (task) {
                        targetContainer.tasks = [...targetContainer.tasks, task]
                        container.tasks = container.tasks.filter(
                            (t) => t.id !== task.id
                        )
                        break
                    }
                }
            }
        },
        createEmptyContainer: {
            reducer: (
                state,
                action: PayloadAction<{
                    date: TasksDate
                    createdAt: string
                    id: string
                }>
            ) => {
                const { date, createdAt, id } = action.payload

                state.containers = {
                    ...state.containers,
                    [date.year]: {
                        ...(state.containers[date.year] || {}),
                        [date.month]: {
                            ...(state.containers[date.year]?.[date.month] ||
                                {}),
                            [date.date]: [
                                {
                                    id,
                                    title: 'to do list',
                                    createdAt,
                                    tasks: [],
                                },
                            ],
                        },
                    },
                }
            },
            prepare: (inputs: { date: TasksDate }) => {
                const createdAt = generateTemporaryTime()
                const id = generateTemporaryId()
                return {
                    payload: {
                        ...inputs,
                        createdAt,
                        id,
                    },
                }
            },
        },
        addTask: {
            reducer: (
                state,
                action: PayloadAction<
                    TaskFormReducerPayload & { id: string; createdAt: string }
                >
            ) => {
                const {
                    container: containerId,
                    date,
                    ...taskInputs
                } = action.payload

                const containers =
                    state.containers[date.year][date.month][date.date]

                state.containers[date.year][date.month][date.date] =
                    containers.map((container) =>
                        container.id === containerId
                            ? {
                                  ...container,
                                  tasks: [
                                      ...container.tasks,
                                      {
                                          userId: 'something something',
                                          attachments: [],
                                          ...taskInputs,
                                          description:
                                              taskInputs.description ?? '',
                                      },
                                  ],
                              }
                            : container
                    )
            },
            prepare: (inputs: TaskFormReducerPayload) => {
                const id = generateTemporaryId()
                const createdAt = generateTemporaryTime()
                return { payload: { ...inputs, id, createdAt } }
            },
        },
        addTaskToDate: {
            reducer: (
                state,
                action: PayloadAction<
                    TaskForDatePayload & { id: string; createdAt: string }
                >
            ) => {
                const { date, containerTitle, ...taskInputs } = action.payload
                state.containers[date.year] = state.containers[date.year] || {}
                state.containers[date.year][date.month] =
                    state.containers[date.year][date.month] || {}
                state.containers[date.year][date.month][date.date] =
                    state.containers[date.year][date.month][date.date] || []

                const containers =
                    state.containers[date.year][date.month][date.date]

                if (containers.length === 0) {
                    containers.push({
                        id: generateTemporaryId(),
                        title: containerTitle || 'to do list',
                        createdAt: generateTemporaryTime(),
                        tasks: [],
                    })
                }

                let targetContainer =
                    (containerTitle &&
                        containers.find(
                            (container) =>
                                container.title.toLowerCase() ===
                                containerTitle.toLowerCase()
                        )) ||
                    containers[0]

                if (!targetContainer && containers.length > 0) {
                    targetContainer = containers[0]
                }

                targetContainer?.tasks.push({
                    userId: 'something something',
                    attachments: [],
                    ...taskInputs,
                    description: taskInputs.description ?? '',
                })
            },
            prepare: (inputs: TaskForDatePayload) => {
                const id = generateTemporaryId()
                const createdAt = generateTemporaryTime()
                return { payload: { ...inputs, id, createdAt } }
            },
        },
        restoreTask: (
            state,
            action: PayloadAction<{
                date: TasksDate
                container: string
                task: Task
            }>
        ) => {
            const { date, container, task } = action.payload
            const targetContainer = state.containers[date.year]?.[date.month]?.[
                date.date
            ]?.find((c) => c.id === container)

            if (!targetContainer) return
            const exists = targetContainer.tasks.some((t) => t.id === task.id)
            if (!exists) {
                targetContainer.tasks.push(task)
            }
        },
        replaceTaskId: (
            state,
            action: PayloadAction<{
                date: TasksDate
                container: string
                fromId: string
                toId: string
            }>
        ) => {
            const { date, container, fromId, toId } = action.payload
            const targetContainer = state.containers[date.year]?.[date.month]?.[
                date.date
            ]?.find((c) => c.id === container)
            if (!targetContainer) return
            const targetTask = targetContainer.tasks.find(
                (task) => task.id === fromId
            )
            if (targetTask) {
                targetTask.id = toId
            }
        },
        /**
         * Replaces the attachments of a task after an upload/delete. The task
         * is looked up across the containers of that day, so callers don't need
         * to know which container it currently sits in.
         */
        setTaskAttachments: (
            state,
            action: PayloadAction<{
                date: TasksDate
                taskId: string
                attachments: TaskAttachment[]
            }>
        ) => {
            const { date, taskId, attachments } = action.payload
            const containers =
                state.containers[date.year]?.[date.month]?.[date.date]
            if (!containers) return
            for (const container of containers) {
                const task = container.tasks.find((t) => t.id === taskId)
                if (task) {
                    task.attachments = attachments
                    return
                }
            }
        },
        deleteTask: (
            state,
            action: PayloadAction<{
                date: TasksDate
                container: string
                taskId: string
            }>
        ) => {
            const {
                date,
                container: targetContainerId,
                taskId,
            } = action.payload
            const container = state.containers[date.year][date.month][
                date.date
            ].find((c) => c.id === targetContainerId)
            if (container) {
                container.tasks = container?.tasks.filter(
                    (task) => task.id !== taskId
                )
            }
        },

        editTask: (
            state,
            action: PayloadAction<TaskFormReducerPayload & { taskId: string }>
        ) => {
            const {
                container: targetContainerId,
                date,
                taskId,
                ...updatedTask
            } = action.payload

            const containers =
                state.containers[date.year][date.month][date.date]

            const containerIndex = containers.findIndex(
                (c) => c.id === targetContainerId
            )

            if (containerIndex == -1) return

            const taskIndex = containers[containerIndex].tasks.findIndex(
                (task) => task.id === taskId
            )

            if (taskIndex !== -1) {
                containers[containerIndex].tasks[taskIndex] = {
                    ...containers[containerIndex].tasks[taskIndex],
                    ...updatedTask,
                }
            }
        },
        addContainer: {
            reducer: (
                state,
                action: PayloadAction<
                    CreateContainerPayload & {
                        containerId: string
                        createdAt: string
                    }
                >
            ) => {
                const { date, title, containerId, createdAt, prevContainerId } =
                    action.payload

                const containers =
                    state.containers[date.year][date.month][date.date]

                const prevContainerIndex = containers.findIndex(
                    (c) => c.id === prevContainerId
                )

                const newContainer = {
                    id: containerId,
                    title,
                    createdAt,
                    tasks: [],
                }

                if (prevContainerIndex !== -1) {
                    state.containers[date.year][date.month][date.date] = [
                        ...containers.slice(0, prevContainerIndex + 1),
                        newContainer,
                        ...containers.slice(prevContainerIndex + 1),
                    ]
                }
            },
            prepare: (inputs: CreateContainerPayload) => {
                const containerId = generateTemporaryId()
                const createdAt = generateTemporaryTime()
                return { payload: { ...inputs, containerId, createdAt } }
            },
        },
        updateContainerTitle: (
            state,
            action: PayloadAction<{
                date: TasksDate
                containerId: string
                title: string
            }>
        ) => {
            const { date, containerId, title } = action.payload
            const targetContainer = state.containers[date.year][date.month][
                date.date
            ].find((c) => c.id === containerId)
            if (targetContainer) {
                targetContainer.title = title
            }
        },
        reOrderContainers: (
            state,
            action: PayloadAction<{
                date: TasksDate
                oldIndex: number
                newIndex: number
            }>
        ) => {
            const { date, oldIndex, newIndex } = action.payload
            const containers =
                state.containers[date.year][date.month][date.date]
            state.containers[date.year][date.month][date.date] = arrayMove(
                containers,
                oldIndex,
                newIndex
            )
        },
        /** Drops every loaded task so nothing leaks between user sessions. */
        resetTasks: (state) => {
            state.containers = {}
            state.tasksStatus = {}
        },
    },
    extraReducers: (builder) => {
        builder
            .addCase(fetchTasksForMonthAsync.pending, (state, action) => {
                const { year, month } = action.meta.arg
                state.tasksStatus[getMonthKey(year, month)] = 'loading'
            })
            .addCase(fetchTasksForMonthAsync.fulfilled, (state, action) => {
                const { year, month } = action.meta.arg
                const key = getMonthKey(year, month)
                if (!action.payload.success) {
                    state.tasksStatus[key] = 'failed'
                    return
                }
                state.tasksStatus[key] = 'succeeded'

                const grouped = groupTasksByDateAndContainer(
                    action.payload.data
                )
                for (const [y, months] of Object.entries(grouped)) {
                    state.containers[y] = state.containers[y] || {}
                    for (const [m, days] of Object.entries(months)) {
                        state.containers[y][m] = state.containers[y][m] || {}
                        for (const [d, dayContainers] of Object.entries(
                            days
                        )) {
                            state.containers[y][m][d] = mergeDayContainers(
                                state.containers[y][m][d],
                                dayContainers
                            )
                        }
                    }
                }
            })
            .addCase(fetchTasksForMonthAsync.rejected, (state, action) => {
                const { year, month } = action.meta.arg
                state.tasksStatus[getMonthKey(year, month)] = 'failed'
            })
            .addCase(logoutAsync.fulfilled, (state) => {
                calendarSlice.caseReducers.resetTasks(state)
            })
    },
})

function generateTemporaryId() {
    const timestamp = Math.floor(Date.now() / 1000)
    const randomPart = Math.random().toString(36).substring(2, 7)
    return `${timestamp}-${randomPart}`
}

function generateTemporaryTime() {
    const date = new Date()
    return date.toISOString()
}

export const {
    nextMonth,
    prevMonth,
    setDisplay,
    nextWeek,
    prevWeek,
    setDate,
    markTask,
    createEmptyContainer,
    addTask,
    addTaskToDate,
    restoreTask,
    replaceTaskId,
    deleteTask,
    setTaskAttachments,
    editTask,
    addContainer,
    updateContainerTitle,
    reOrderContainers,
    resetTasks,
} = calendarSlice.actions
export default calendarSlice.reducer
