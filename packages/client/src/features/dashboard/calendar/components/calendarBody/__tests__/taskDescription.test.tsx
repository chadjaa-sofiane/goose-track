import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Provider } from 'react-redux'
import { ToastProvider } from '@/components/toast/toastProvider'
import { createStore } from '@/redux/store'
import {
    addTaskToDate,
    createEmptyContainer,
    type TasksDate,
} from '@/redux/calendarSlice'
import { updateTaskById, uploadTask } from '@/api/calendarApi'
import { TASK_DESCRIPTION_MAX_LENGTH } from '@/lib/taskDescription'
import { AddTask } from '../TaskForm'
import CalendarDay from '../calendarDay'
import CalendarMonth from '../calendarMonth'

vi.mock('@/api/calendarApi', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/api/calendarApi')>()),
    uploadTask: vi.fn(),
    updateTaskById: vi.fn(),
}))
vi.mock('@/api/attachmentsApi', () => ({
    uploadTaskAttachment: vi.fn(),
    deleteTaskAttachment: vi.fn(),
    fetchTaskAttachmentBlob: vi.fn(),
}))

const mockedUploadTask = vi.mocked(uploadTask)
const mockedUpdateTask = vi.mocked(updateTaskById)

const TASK_ID = '65b3f1f1f1f1f1f1f1f1f1f1'
const LONG_DESCRIPTION =
    'Collect the numbers from finance, then draft the summary.\n\n' +
    'Remember to attach the charts and ask Ana to review the wording before ' +
    'it goes out on Friday – she knows the client best.'

const persisted = (overrides: Record<string, unknown> = {}) => ({
    _id: TASK_ID,
    title: 'write the report',
    description: '',
    start: '00:00',
    end: '23:59',
    priority: 'low' as const,
    date: '2024-01-10T00:00:00.000Z',
    container: 'to do list',
    userId: 'u1',
    createdAt: '2024-01-10T09:00:00.000Z',
    updatedAt: '2024-01-10T09:00:00.000Z',
    attachments: [],
    ...overrides,
})

const renderWith = (store: ReturnType<typeof createStore>, ui: JSX.Element) => {
    render(
        <Provider store={store}>
            <ToastProvider>{ui}</ToastProvider>
        </Provider>
    )
    return userEvent.setup()
}

const dayTasks = (store: ReturnType<typeof createStore>, date: TasksDate) =>
    store.getState().calendar.containers[date.year][date.month][date.date][0]
        .tasks

describe('task description', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mockedUpdateTask.mockImplementation(async (_id, inputs) => ({
            success: true,
            data: persisted(inputs as Record<string, unknown>),
            errors: null,
        }))
    })

    describe('creating a task', () => {
        const date = { year: 2024, month: 0, date: 10 }

        const renderAddTask = () => {
            const store = createStore()
            store.dispatch(createEmptyContainer({ date }))
            const container =
                store.getState().calendar.containers[date.year][date.month][
                    date.date
                ][0]
            const user = renderWith(
                store,
                <AddTask
                    container={container.id}
                    date={date}
                    title={container.title}
                />
            )
            return { store, user }
        }

        const openForm = async (user: ReturnType<typeof userEvent.setup>) => {
            await user.click(screen.getByRole('button', { name: /add task/i }))
            await user.type(screen.getByLabelText('title'), 'write the report')
        }

        it('saves the description with the task (trimmed, line breaks kept)', async () => {
            mockedUploadTask.mockResolvedValue({
                success: true,
                data: persisted({ description: 'line one\nline two' }),
                errors: null,
            })
            const { store, user } = renderAddTask()
            await openForm(user)

            await user.type(
                screen.getByLabelText(/description/i),
                '  line one{Enter}line two  '
            )
            await user.click(screen.getByRole('button', { name: 'Add' }))

            await waitFor(() =>
                expect(mockedUploadTask).toHaveBeenCalledWith(
                    expect.objectContaining({
                        title: 'write the report',
                        description: 'line one\nline two',
                    })
                )
            )
            await waitFor(() =>
                expect(dayTasks(store, date)[0]).toMatchObject({
                    id: TASK_ID,
                    description: 'line one\nline two',
                })
            )
        })

        it('is optional', async () => {
            mockedUploadTask.mockResolvedValue({
                success: true,
                data: persisted(),
                errors: null,
            })
            const { store, user } = renderAddTask()
            await openForm(user)

            await user.click(screen.getByRole('button', { name: 'Add' }))

            await waitFor(() => expect(mockedUploadTask).toHaveBeenCalled())
            expect(mockedUploadTask.mock.calls[0][0].description).toBe('')
            await waitFor(() =>
                expect(dayTasks(store, date)[0].description).toBe('')
            )
        })

        it('counts characters and refuses text over the limit', async () => {
            const { user } = renderAddTask()
            await openForm(user)

            const field = screen.getByLabelText(/description/i)
            expect(
                screen.getByText(`0/${TASK_DESCRIPTION_MAX_LENGTH}`)
            ).toBeInTheDocument()

            // paste rather than type 2001 characters one by one
            await user.click(field)
            await user.paste('a'.repeat(TASK_DESCRIPTION_MAX_LENGTH + 1))

            expect(
                screen.getByText(
                    `${
                        TASK_DESCRIPTION_MAX_LENGTH + 1
                    }/${TASK_DESCRIPTION_MAX_LENGTH}`
                )
            ).toBeInTheDocument()
            // nothing is cut off silently
            expect(field).toHaveValue(
                'a'.repeat(TASK_DESCRIPTION_MAX_LENGTH + 1)
            )

            await user.click(screen.getByRole('button', { name: 'Add' }))

            expect(
                await screen.findByTestId('error-message-description')
            ).toHaveTextContent(/at most 2000 characters/)
            expect(mockedUploadTask).not.toHaveBeenCalled()
        })
    })

    describe('on the board', () => {
        it('shows a short preview on the card', async () => {
            const store = createStore()
            const { year, month, date } = store.getState().calendar
            const today = { year, month, date }
            store.dispatch(createEmptyContainer({ date: today }))
            store.dispatch(
                addTaskToDate({
                    date: today,
                    title: 'write the report',
                    description: 'word '.repeat(60).trim(),
                    start: '10:00',
                    end: '12:00',
                    priority: 'low',
                })
            )
            store.dispatch(
                addTaskToDate({
                    date: today,
                    title: 'no description here',
                    start: '13:00',
                    end: '14:00',
                    priority: 'low',
                })
            )

            renderWith(store, <CalendarDay />)

            const previews = screen.getAllByTestId('task-description-preview')
            // only the task that has a description gets one
            expect(previews).toHaveLength(1)
            expect(previews[0].textContent?.endsWith('…')).toBe(true)
            expect(previews[0].textContent!.length).toBeLessThan(130)
            // the full text is still available on hover
            expect(previews[0]).toHaveAttribute(
                'title',
                'word '.repeat(60).trim()
            )
        })

        it('shows the full text in the edit dialog, and can clear it', async () => {
            const store = createStore()
            const { year, month, date } = store.getState().calendar
            const today = { year, month, date }
            store.dispatch(createEmptyContainer({ date: today }))
            store.dispatch(
                addTaskToDate({
                    date: today,
                    title: 'write the report',
                    description: LONG_DESCRIPTION,
                    start: '10:00',
                    end: '12:00',
                    priority: 'low',
                })
            )
            // the task must exist on the server to be edited
            const local = dayTasks(store, today)[0]
            store.dispatch({
                type: 'calendar/replaceTaskId',
                payload: {
                    date: today,
                    container:
                        store.getState().calendar.containers[year][month][
                            date
                        ][0].id,
                    fromId: local.id,
                    toId: TASK_ID,
                },
            })

            const user = renderWith(store, <CalendarDay />)
            const card = screen.getByText('write the report').closest('li')!
            // pencil icon: the second action icon on the card
            const icons = card.querySelectorAll('svg')
            await user.click(icons[icons.length - 2])

            const field = await screen.findByLabelText(/description/i)
            expect(field).toHaveValue(LONG_DESCRIPTION)

            await user.clear(field)
            await user.click(screen.getByRole('button', { name: 'Edit' }))

            await waitFor(() =>
                expect(mockedUpdateTask).toHaveBeenCalledWith(
                    TASK_ID,
                    expect.objectContaining({ description: '' })
                )
            )
            await waitFor(() =>
                expect(
                    screen.queryByTestId('task-description-preview')
                ).not.toBeInTheDocument()
            )
            expect(dayTasks(store, today)[0].description).toBe('')
        })

        it('restores the previous description when saving fails', async () => {
            mockedUpdateTask.mockResolvedValue({
                success: false,
                data: null,
                errors: null,
            })
            const store = createStore()
            const { year, month, date } = store.getState().calendar
            const today = { year, month, date }
            store.dispatch(createEmptyContainer({ date: today }))
            store.dispatch(
                addTaskToDate({
                    date: today,
                    title: 'write the report',
                    description: 'the original text',
                    start: '10:00',
                    end: '12:00',
                    priority: 'low',
                })
            )
            const local = dayTasks(store, today)[0]
            store.dispatch({
                type: 'calendar/replaceTaskId',
                payload: {
                    date: today,
                    container:
                        store.getState().calendar.containers[year][month][
                            date
                        ][0].id,
                    fromId: local.id,
                    toId: TASK_ID,
                },
            })

            const user = renderWith(store, <CalendarDay />)
            const card = screen.getByText('write the report').closest('li')!
            const icons = card.querySelectorAll('svg')
            await user.click(icons[icons.length - 2])

            const field = await screen.findByLabelText(/description/i)
            await user.clear(field)
            await user.type(field, 'a change that will fail')
            await user.click(screen.getByRole('button', { name: 'Edit' }))

            await waitFor(() =>
                expect(
                    screen.getByText(/task update failed/i)
                ).toBeInTheDocument()
            )
            expect(dayTasks(store, today)[0].description).toBe(
                'the original text'
            )
        })
    })

    describe('in the month view', () => {
        it("shows the full text in the day's task details", async () => {
            const store = createStore()
            const { year, month } = store.getState().calendar
            const day = { year, month, date: 15 }
            store.dispatch(createEmptyContainer({ date: day }))
            store.dispatch(
                addTaskToDate({
                    date: day,
                    title: 'write the report',
                    description: LONG_DESCRIPTION,
                    start: '10:00',
                    end: '12:00',
                    priority: 'low',
                })
            )

            const user = renderWith(store, <CalendarMonth />)
            // the task tag sits inside the day's cell; clicking opens the day
            await user.click(screen.getByText('write the report'))

            const details = await screen.findByTestId('task-description')
            // full text, line breaks preserved (not the card preview)
            expect(details.textContent).toBe(LONG_DESCRIPTION)
            expect(details).toHaveClass('whitespace-pre-wrap')
            const dialog = details.closest('div.rounded-xl')!
            expect(
                within(dialog as HTMLElement).queryByText(/…$/)
            ).not.toBeInTheDocument()
        })
    })
})
