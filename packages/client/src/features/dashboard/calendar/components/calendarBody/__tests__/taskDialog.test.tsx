import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Provider } from 'react-redux'
import { ToastProvider } from '@/components/toast/toastProvider'
import { createStore } from '@/redux/store'
import {
    addContainer,
    addTaskToDate,
    createEmptyContainer,
    replaceTaskId,
    type TasksDate,
} from '@/redux/calendarSlice'
import { updateTaskById, uploadTask } from '@/api/calendarApi'
import { uploadTaskAttachment } from '@/api/attachmentsApi'
import { resetAttachmentUrlCache } from '../../attachments/attachmentUrlCache'
import { AddTask } from '../TaskForm'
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
const mockedUploadAttachment = vi.mocked(uploadTaskAttachment)

const TASK_ID = '65b3f1f1f1f1f1f1f1f1f1f1'
const pdf = () => new File(['x'], 'spec.pdf', { type: 'application/pdf' })

const renderWithStore = (
    store: ReturnType<typeof createStore>,
    ui: JSX.Element
) => {
    render(
        <Provider store={store}>
            <ToastProvider>{ui}</ToastProvider>
        </Provider>
    )
    return userEvent.setup()
}

const dayContainers = (store: ReturnType<typeof createStore>, d: TasksDate) =>
    store.getState().calendar.containers[d.year][d.month][d.date]

beforeEach(() => {
    resetAttachmentUrlCache()
    vi.clearAllMocks()
    URL.createObjectURL = vi.fn(() => 'blob:preview-url')
    URL.revokeObjectURL = vi.fn()
})

describe('task dialog: closing without saving', () => {
    const date = { year: 2024, month: 0, date: 10 }

    const renderAddTask = () => {
        const store = createStore()
        store.dispatch(createEmptyContainer({ date }))
        const [container] = dayContainers(store, date)
        const user = renderWithStore(
            store,
            <AddTask
                container={container.id}
                date={date}
                title={container.title}
            />
        )
        return { store, user }
    }

    const fillIn = async (user: ReturnType<typeof userEvent.setup>) => {
        await user.click(screen.getByRole('button', { name: /add task/i }))
        await user.type(screen.getByLabelText('title'), 'a half-written task')
        await user.type(screen.getByLabelText(/description/i), 'some notes')
        await user.upload(screen.getByTestId('attachments-input'), pdf())
    }

    const reopen = async (user: ReturnType<typeof userEvent.setup>) => {
        await waitFor(() =>
            expect(screen.queryByLabelText('title')).not.toBeInTheDocument()
        )
        await user.click(screen.getByRole('button', { name: /add task/i }))
    }

    const expectClean = () => {
        expect(screen.getByLabelText('title')).toHaveValue('')
        expect(screen.getByLabelText(/description/i)).toHaveValue('')
        expect(screen.queryByText('spec.pdf')).not.toBeInTheDocument()
        expect(screen.getByText('(0/10)')).toBeInTheDocument()
    }

    it('cancel closes the dialog and discards what was typed and queued', async () => {
        const { store, user } = renderAddTask()
        await fillIn(user)

        await user.click(screen.getByRole('button', { name: /cancel/i }))
        await reopen(user)

        expectClean()
        expect(mockedUploadTask).not.toHaveBeenCalled()
        expect(mockedUploadAttachment).not.toHaveBeenCalled()
        expect(dayContainers(store, date)[0].tasks).toHaveLength(0)
    })

    it('the close button does the same', async () => {
        const { user } = renderAddTask()
        await fillIn(user)

        await user.click(screen.getByRole('button', { name: 'Close' }))
        await reopen(user)

        expectClean()
    })

    it('clicking outside the dialog does the same', async () => {
        const { user } = renderAddTask()
        await fillIn(user)

        await user.click(document.querySelector('.backdrop-blur-sm')!)
        await reopen(user)

        expectClean()
    })

    it('cannot be closed while the task and its files are being saved', async () => {
        let finishSave: (() => void) | undefined
        mockedUploadTask.mockImplementation(
            () =>
                new Promise<Awaited<ReturnType<typeof uploadTask>>>(
                    (resolve) => {
                        finishSave = () =>
                            resolve({
                                success: false,
                                data: null,
                                errors: null,
                            })
                    }
                )
        )
        const { user } = renderAddTask()
        await fillIn(user)

        await user.click(screen.getByRole('button', { name: 'Add' }))
        await waitFor(() => expect(finishSave).toBeDefined())

        expect(screen.getByRole('button', { name: /cancel/i })).toBeDisabled()
        expect(screen.getByRole('button', { name: 'Close' })).toBeDisabled()
        await user.click(document.querySelector('.backdrop-blur-sm')!)
        expect(screen.getByLabelText('title')).toHaveValue(
            'a half-written task'
        )

        finishSave?.()
        // the save failed: the dialog stays, with the input intact
        await waitFor(() =>
            expect(
                screen.getByRole('button', { name: /cancel/i })
            ).toBeEnabled()
        )
        expect(screen.getByText('spec.pdf')).toBeInTheDocument()
    })
})

describe('task dialog layout', () => {
    it('puts the fields on the left and the attachments on the right', async () => {
        const date = { year: 2024, month: 0, date: 10 }
        const store = createStore()
        store.dispatch(createEmptyContainer({ date }))
        const [container] = dayContainers(store, date)
        const user = renderWithStore(
            store,
            <AddTask
                container={container.id}
                date={date}
                title={container.title}
            />
        )

        await user.click(screen.getByRole('button', { name: /add task/i }))

        const fields = screen.getByTestId('task-form-fields')
        const attachments = screen.getByTestId('task-form-attachments')
        // fields column
        for (const label of ['title', /description/i, 'start', 'end']) {
            expect(within(fields).getByLabelText(label)).toBeInTheDocument()
        }
        expect(within(fields).queryByTestId('attachments-field')).toBeNull()
        // attachments column
        expect(
            within(attachments).getByTestId('attachments-field')
        ).toBeInTheDocument()
        // left column first, then the attachments column, side by side from md
        const grid = fields.parentElement!
        expect(grid).toBe(attachments.parentElement)
        expect(grid.children[0]).toBe(fields)
        expect(grid.children[1]).toBe(attachments)
        expect(grid.className).toContain('md:grid-cols-')
        // and the dialog is the wide variant
        expect(grid.closest('.w-\\[60rem\\]')).not.toBeNull()
    })
})

describe('month view: editing a task', () => {
    const setupMonth = () => {
        const store = createStore()
        const { year, month } = store.getState().calendar
        const day = { year, month, date: 15 }
        store.dispatch(createEmptyContainer({ date: day }))
        const [todo] = dayContainers(store, day)
        store.dispatch(
            addContainer({
                date: day,
                title: 'done list',
                prevContainerId: todo.id,
            })
        )
        store.dispatch(
            addTaskToDate({
                date: day,
                containerTitle: 'done list',
                title: 'write the report',
                description: 'the original notes',
                start: '10:00',
                end: '12:00',
                priority: 'low',
            })
        )
        const done = dayContainers(store, day)[1]
        store.dispatch(
            replaceTaskId({
                date: day,
                container: done.id,
                fromId: done.tasks[0].id,
                toId: TASK_ID,
            })
        )
        return { store, day }
    }

    const openEditor = async (user: ReturnType<typeof userEvent.setup>) => {
        await user.click(screen.getByText('write the report'))
        await user.click(
            await screen.findByRole('button', { name: 'Edit write the report' })
        )
    }

    it('opens the full task dialog, including attachments', async () => {
        mockedUploadAttachment.mockResolvedValue({
            success: true,
            data: {
                _id: 'att1',
                name: 'spec.pdf',
                size: 1,
                mimeType: 'application/pdf',
                uploadedAt: '2024-01-10T09:00:00.000Z',
            },
            errors: null,
        })
        const { store, day } = setupMonth()
        const user = renderWithStore(store, <CalendarMonth />)

        await openEditor(user)

        expect(screen.getByLabelText('title')).toHaveValue('write the report')
        expect(screen.getByLabelText(/description/i)).toHaveValue(
            'the original notes'
        )

        await user.upload(screen.getByTestId('attachments-input'), pdf())

        await waitFor(() =>
            expect(mockedUploadAttachment).toHaveBeenCalledWith(
                TASK_ID,
                expect.any(File),
                expect.anything()
            )
        )
        await waitFor(() =>
            expect(
                dayContainers(store, day)[1].tasks[0].attachments
            ).toHaveLength(1)
        )
    })

    it("saves changes against the task's own container", async () => {
        mockedUpdateTask.mockResolvedValue({
            success: true,
            data: {} as never,
            errors: null,
        })
        const { store, day } = setupMonth()
        const user = renderWithStore(store, <CalendarMonth />)

        await openEditor(user)
        const description = screen.getByLabelText(/description/i)
        await user.clear(description)
        await user.type(description, 'updated notes')
        await user.click(screen.getByRole('button', { name: 'Edit' }))

        await waitFor(() =>
            expect(mockedUpdateTask).toHaveBeenCalledWith(
                TASK_ID,
                expect.objectContaining({
                    description: 'updated notes',
                    // not the day's first container ("to do list")
                    container: 'done list',
                })
            )
        )
        const [todo, done] = dayContainers(store, day)
        expect(todo.tasks).toHaveLength(0)
        expect(done.tasks[0].description).toBe('updated notes')
    })
})
