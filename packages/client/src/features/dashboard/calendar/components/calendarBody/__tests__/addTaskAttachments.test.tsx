import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Provider } from 'react-redux'
import { ToastProvider } from '@/components/toast/toastProvider'
import { createStore } from '@/redux/store'
import { createEmptyContainer } from '@/redux/calendarSlice'
import { uploadTask } from '@/api/calendarApi'
import { uploadTaskAttachment } from '@/api/attachmentsApi'
import { AddTask } from '../TaskForm'

vi.mock('@/api/calendarApi', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/api/calendarApi')>()),
    uploadTask: vi.fn(),
}))
vi.mock('@/api/attachmentsApi', () => ({
    uploadTaskAttachment: vi.fn(),
    deleteTaskAttachment: vi.fn(),
    fetchTaskAttachmentBlob: vi.fn(),
}))

const mockedUploadTask = vi.mocked(uploadTask)
const mockedUploadAttachment = vi.mocked(uploadTaskAttachment)

const NEW_TASK_ID = '65b3f1f1f1f1f1f1f1f1f1f1'
const date = { year: 2024, month: 0, date: 10 }

const persistedTask = {
    _id: NEW_TASK_ID,
    title: 'write the report',
    start: '00:00',
    end: '23:59',
    priority: 'low' as const,
    date: '2024-01-10T00:00:00.000Z',
    container: 'to do list',
    userId: 'u1',
    createdAt: '2024-01-10T09:00:00.000Z',
    updatedAt: '2024-01-10T09:00:00.000Z',
    attachments: [],
}

const attachment = {
    _id: 'att1',
    name: 'spec.pdf',
    size: 1024,
    mimeType: 'application/pdf',
    uploadedAt: '2024-01-10T09:00:01.000Z',
}

const makeFile = (name: string, type = 'application/pdf') =>
    new File(['x'], name, { type })

const renderAddTask = () => {
    const store = createStore()
    store.dispatch(createEmptyContainer({ date }))
    const container =
        store.getState().calendar.containers[date.year][date.month][
            date.date
        ][0]

    render(
        <Provider store={store}>
            <ToastProvider>
                <AddTask
                    container={container.id}
                    date={date}
                    title={container.title}
                />
            </ToastProvider>
        </Provider>
    )
    return { store, user: userEvent.setup(), container }
}

const openAndFill = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByRole('button', { name: /add task/i }))
    await user.type(screen.getByLabelText('title'), 'write the report')
}

describe('creating a task with attachments', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mockedUploadTask.mockResolvedValue({
            success: true,
            data: persistedTask,
            errors: null,
        })
        mockedUploadAttachment.mockResolvedValue({
            success: true,
            data: attachment,
            errors: null,
        })
        URL.createObjectURL = vi.fn(() => 'blob:preview-url')
        URL.revokeObjectURL = vi.fn()
    })

    it('queues files, then uploads them to the task the server created', async () => {
        const { store, user } = renderAddTask()
        await openAndFill(user)

        await user.upload(
            screen.getByTestId('attachments-input'),
            makeFile('spec.pdf')
        )
        // nothing is sent before the task exists
        expect(mockedUploadAttachment).not.toHaveBeenCalled()
        expect(
            screen.getByText(/waiting for the task to be saved/i)
        ).toBeInTheDocument()

        await user.click(screen.getByRole('button', { name: 'Add' }))

        await waitFor(() => expect(mockedUploadTask).toHaveBeenCalledTimes(1))
        await waitFor(() =>
            expect(mockedUploadAttachment).toHaveBeenCalledWith(
                NEW_TASK_ID,
                expect.any(File),
                expect.anything()
            )
        )

        // the dialog closes once the task and its files are saved
        await waitFor(() =>
            expect(
                screen.queryByRole('button', { name: 'Add' })
            ).not.toBeInTheDocument()
        )

        const task =
            store.getState().calendar.containers[date.year][date.month][
                date.date
            ][0].tasks[0]
        expect(task.id).toBe(NEW_TASK_ID)
        expect(task.attachments).toEqual([attachment])
    })

    it('keeps the task when an attachment upload fails and says so', async () => {
        mockedUploadAttachment.mockResolvedValue({
            success: false,
            data: null,
            errors: { message: 'The file storage is unavailable.' },
        })
        const { store, user } = renderAddTask()
        await openAndFill(user)

        await user.upload(
            screen.getByTestId('attachments-input'),
            makeFile('spec.pdf')
        )
        await user.click(screen.getByRole('button', { name: 'Add' }))

        await waitFor(() =>
            expect(
                screen.getByText(/1 file could not be uploaded/i)
            ).toBeInTheDocument()
        )
        const tasks =
            store.getState().calendar.containers[date.year][date.month][
                date.date
            ][0].tasks
        expect(tasks).toHaveLength(1)
        expect(tasks[0].id).toBe(NEW_TASK_ID)
    })

    it('does not upload files (or lose them) when the task itself fails to save', async () => {
        mockedUploadTask.mockResolvedValue({
            success: false,
            data: null,
            errors: null,
        })
        const { store, user } = renderAddTask()
        await openAndFill(user)

        await user.upload(
            screen.getByTestId('attachments-input'),
            makeFile('spec.pdf')
        )
        await user.click(screen.getByRole('button', { name: 'Add' }))

        await waitFor(() =>
            expect(screen.getByText(/task save failed/i)).toBeInTheDocument()
        )
        expect(mockedUploadAttachment).not.toHaveBeenCalled()
        // the optimistic task was rolled back, the dialog and the file stay
        expect(
            store.getState().calendar.containers[date.year][date.month][
                date.date
            ][0].tasks
        ).toHaveLength(0)
        expect(screen.getByRole('button', { name: 'Add' })).toBeInTheDocument()
        expect(screen.getByText('spec.pdf')).toBeInTheDocument()
    })
})
