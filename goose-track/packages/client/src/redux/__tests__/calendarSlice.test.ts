import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createStore } from '../store'
import calendarReducer, {
    addTask,
    addTaskToDate,
    createEmptyContainer,
    fetchTasksForMonthAsync,
    getMonthKey,
    groupTasksByDateAndContainer,
    setTaskAttachments,
} from '../calendarSlice'
import { logoutAsync } from '../authSlice'
import * as calendarApi from '@/api/calendarApi'
import type { PersistedTask } from '@/api/calendarApi'

vi.mock('@/api/calendarApi', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@/api/calendarApi')>()
    return { ...actual, fetchTasks: vi.fn() }
})

const mockedFetchTasks = vi.mocked(calendarApi.fetchTasks)

const persistedTask = (
    overrides: Partial<PersistedTask> & { _id: string; date: string }
): PersistedTask => ({
    title: 'a task title',
    start: '10:00',
    end: '12:00',
    priority: 'low',
    container: 'to do list',
    userId: 'user-1',
    createdAt: '2024-01-01T00:00:00.000Z',
    updatedAt: '2024-01-01T00:00:00.000Z',
    ...overrides,
})

// dates are built the same way the client creates tasks: local midnight -> ISO
const localDay = (year: number, month: number, date: number) =>
    calendarApi.toTaskDateISO({ year, month, date })

describe('groupTasksByDateAndContainer', () => {
    it('groups tasks by local calendar day and by their container field', () => {
        const grouped = groupTasksByDateAndContainer([
            persistedTask({ _id: 'a'.repeat(24), date: localDay(2024, 0, 5), container: 'done list', title: 'done one' }),
            persistedTask({ _id: 'b'.repeat(24), date: localDay(2024, 0, 5), container: 'to do list', title: 'todo one' }),
            persistedTask({ _id: 'c'.repeat(24), date: localDay(2024, 0, 5), container: 'to do list', title: 'todo two' }),
            persistedTask({ _id: 'd'.repeat(24), date: localDay(2024, 0, 9), container: 'custom', title: 'custom one' }),
        ])

        const day5 = grouped[2024][0][5]
        expect(day5.map((c) => c.title)).toEqual(['to do list', 'done list'])
        expect(day5[0].tasks.map((t) => t.title)).toEqual(['todo one', 'todo two'])
        expect(day5[1].tasks.map((t) => t.title)).toEqual(['done one'])

        const day9 = grouped[2024][0][9]
        expect(day9).toHaveLength(1)
        expect(day9[0].title).toBe('custom')
        expect(day9[0].tasks[0]).toMatchObject({
            id: 'd'.repeat(24),
            title: 'custom one',
            userId: 'user-1',
        })
    })

    it('sorts the default containers first and any custom ones after them', () => {
        const day = localDay(2024, 2, 1)
        const grouped = groupTasksByDateAndContainer([
            persistedTask({ _id: '1'.repeat(24), date: day, container: 'zzz' }),
            persistedTask({ _id: '2'.repeat(24), date: day, container: 'progress list' }),
            persistedTask({ _id: '3'.repeat(24), date: day, container: 'aaa' }),
            persistedTask({ _id: '4'.repeat(24), date: day, container: 'to do list' }),
        ])
        expect(grouped[2024][2][1].map((c) => c.title)).toEqual([
            'to do list',
            'progress list',
            'aaa',
            'zzz',
        ])
    })

    it('matches container titles case-insensitively', () => {
        const day = localDay(2024, 2, 1)
        const grouped = groupTasksByDateAndContainer([
            persistedTask({ _id: '1'.repeat(24), date: day, container: 'To Do List' }),
            persistedTask({ _id: '2'.repeat(24), date: day, container: 'to do list' }),
        ])
        expect(grouped[2024][2][1]).toHaveLength(1)
        expect(grouped[2024][2][1][0].tasks).toHaveLength(2)
    })

    it('returns an empty structure when there are no tasks', () => {
        expect(groupTasksByDateAndContainer([])).toEqual({})
    })
})

describe('getVisibleMonthRange', () => {
    it('covers the whole month grid, built the same way task dates are built', () => {
        // January 2024 starts on a Monday and ends on a Wednesday, so the grid
        // shows Sun 31 Dec 2023 -> Sat 3 Feb 2024
        const { start, end } = calendarApi.getVisibleMonthRange(2024, 0)
        expect(start).toBe(calendarApi.toTaskDateISO({ year: 2023, month: 11, date: 31 }))
        expect(end).toBe(calendarApi.toTaskDateEndISO({ year: 2024, month: 1, date: 3 }))
        expect(new Date(end).getTime()).toBeGreaterThan(new Date(start).getTime())
    })

    it('includes tasks created on the last visible day', () => {
        const { end } = calendarApi.getVisibleMonthRange(2024, 0)
        const lastVisibleDayTask = calendarApi.toTaskDateISO({ year: 2024, month: 1, date: 3 })
        expect(new Date(lastVisibleDayTask) <= new Date(end)).toBe(true)
    })
})

describe('fetchTasksForMonthAsync', () => {
    beforeEach(() => {
        mockedFetchTasks.mockReset()
    })

    it('loads the month and stores the grouped tasks', async () => {
        mockedFetchTasks.mockResolvedValue({
            success: true,
            data: [
                persistedTask({ _id: 'a'.repeat(24), date: localDay(2024, 0, 5) }),
                persistedTask({ _id: 'b'.repeat(24), date: localDay(2024, 0, 5), container: 'done list' }),
            ],
            errors: null,
        })
        const store = createStore()

        await store.dispatch(fetchTasksForMonthAsync({ year: 2024, month: 0 }))

        expect(mockedFetchTasks).toHaveBeenCalledWith(calendarApi.getVisibleMonthRange(2024, 0))
        const state = store.getState().calendar
        expect(state.tasksStatus[getMonthKey(2024, 0)]).toBe('succeeded')
        expect(state.containers[2024][0][5].map((c) => c.title)).toEqual(['to do list', 'done list'])
    })

    it('does not refetch a month that is already loaded', async () => {
        mockedFetchTasks.mockResolvedValue({ success: true, data: [], errors: null })
        const store = createStore()

        await store.dispatch(fetchTasksForMonthAsync({ year: 2024, month: 0 }))
        await store.dispatch(fetchTasksForMonthAsync({ year: 2024, month: 0 }))
        await store.dispatch(fetchTasksForMonthAsync({ year: 2024, month: 1 }))

        expect(mockedFetchTasks).toHaveBeenCalledTimes(2)
    })

    it('marks the month as failed when the API reports an error', async () => {
        mockedFetchTasks.mockResolvedValue({
            success: false,
            data: null,
            errors: null,
        })
        const store = createStore()

        await store.dispatch(fetchTasksForMonthAsync({ year: 2024, month: 0 }))

        expect(store.getState().calendar.tasksStatus[getMonthKey(2024, 0)]).toBe('failed')
        expect(store.getState().calendar.containers).toEqual({})
    })

    it('replaces persisted tasks with server data but keeps optimistic (not yet persisted) ones', async () => {
        mockedFetchTasks.mockResolvedValue({
            success: true,
            data: [persistedTask({ _id: 'a'.repeat(24), date: localDay(2024, 0, 5), title: 'from server' })],
            errors: null,
        })
        const store = createStore()
        const date = { year: 2024, month: 0, date: 5 }

        // seed the day with a previously loaded (now stale) persisted task...
        store.dispatch({
            type: fetchTasksForMonthAsync.fulfilled.type,
            payload: {
                success: true,
                data: [persistedTask({ _id: 'f'.repeat(24), date: localDay(2024, 0, 5), title: 'stale persisted' })],
                errors: null,
            },
            meta: { arg: { year: 2023, month: 11 }, requestId: 'x', requestStatus: 'fulfilled' },
        })
        // ...and an in-flight optimistic task with a temporary id
        const [existingContainer] = store.getState().calendar.containers[2024][0][5]
        store.dispatch(
            addTask({
                container: existingContainer.id,
                date,
                title: 'optimistic task',
                start: '09:00',
                end: '10:00',
                priority: 'low',
            })
        )

        await store.dispatch(fetchTasksForMonthAsync({ year: 2024, month: 0 }))

        const [container] = store.getState().calendar.containers[2024][0][5]
        expect(container.id).toBe(existingContainer.id)
        expect(container.tasks.map((t) => t.title)).toEqual(['from server', 'optimistic task'])
    })

    it('clears all loaded tasks on logout', () => {
        const loaded = calendarReducer(undefined, {
            type: fetchTasksForMonthAsync.fulfilled.type,
            payload: {
                success: true,
                data: [persistedTask({ _id: 'a'.repeat(24), date: localDay(2024, 0, 5) })],
                errors: null,
            },
            meta: { arg: { year: 2024, month: 0 }, requestId: 'x', requestStatus: 'fulfilled' },
        })
        expect(loaded.containers[2024]).toBeDefined()

        const afterLogout = calendarReducer(loaded, {
            type: logoutAsync.fulfilled.type,
            payload: false,
        })
        expect(afterLogout.containers).toEqual({})
        expect(afterLogout.tasksStatus).toEqual({})
    })
})

describe('task attachments in the calendar state', () => {
    const date = { year: 2024, month: 0, date: 10 }
    const attachment = {
        _id: 'att1',
        name: 'spec.pdf',
        size: 1024,
        mimeType: 'application/pdf',
        uploadedAt: '2024-01-10T09:00:00.000Z',
    }

    const storeWithTask = () => {
        const store = createStore()
        store.dispatch(createEmptyContainer({ date }))
        store.dispatch(
            addTaskToDate({
                date,
                title: 'a task title',
                start: '10:00',
                end: '12:00',
                priority: 'low',
            })
        )
        return store
    }

    const taskOf = (store: ReturnType<typeof createStore>) =>
        store.getState().calendar.containers[date.year][date.month][date.date][0]
            .tasks[0]

    it('gives newly created tasks an empty attachment list', () => {
        expect(taskOf(storeWithTask()).attachments).toEqual([])
    })

    it('keeps the attachments of tasks loaded from the API', () => {
        const grouped = groupTasksByDateAndContainer([
            persistedTask({
                _id: 'task-1',
                date: localDay(2024, 0, 10),
                attachments: [attachment],
            }),
            persistedTask({ _id: 'task-2', date: localDay(2024, 0, 10) }),
        ])
        const tasks = grouped[2024][0][10][0].tasks
        expect(tasks[0].attachments).toEqual([attachment])
        // tasks stored before the feature existed have none
        expect(tasks[1].attachments).toEqual([])
    })

    it('setTaskAttachments replaces them, wherever the task sits', () => {
        const store = storeWithTask()
        const taskId = taskOf(store).id

        store.dispatch(
            setTaskAttachments({ date, taskId, attachments: [attachment] })
        )
        expect(taskOf(store).attachments).toEqual([attachment])

        store.dispatch(setTaskAttachments({ date, taskId, attachments: [] }))
        expect(taskOf(store).attachments).toEqual([])
    })

    it('ignores unknown tasks and days instead of throwing', () => {
        const store = storeWithTask()
        const before = store.getState().calendar.containers

        store.dispatch(
            setTaskAttachments({
                date,
                taskId: 'does-not-exist',
                attachments: [attachment],
            })
        )
        store.dispatch(
            setTaskAttachments({
                date: { year: 2030, month: 5, date: 1 },
                taskId: 'whatever',
                attachments: [attachment],
            })
        )

        expect(store.getState().calendar.containers).toEqual(before)
    })
})
