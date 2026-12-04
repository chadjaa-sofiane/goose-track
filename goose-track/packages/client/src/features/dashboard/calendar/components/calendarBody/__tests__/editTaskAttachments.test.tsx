import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Provider } from 'react-redux'
import { ToastProvider } from '@/components/toast/toastProvider'
import { useAppDispatch, useAppSelector } from '@/hooks/reduxHooks'
import { createStore } from '@/redux/store'
import {
    addTaskToDate,
    createEmptyContainer,
    nextMonth,
    type Task,
} from '@/redux/calendarSlice'
import { uploadTaskAttachment } from '@/api/attachmentsApi'
import { UseEditTask } from '../TaskForm'

vi.mock('@/api/calendarApi', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/api/calendarApi')>()),
    updateTaskById: vi
        .fn()
        .mockResolvedValue({ success: true, data: {}, errors: null }),
}))
vi.mock('@/api/attachmentsApi', () => ({
    uploadTaskAttachment: vi.fn(),
    deleteTaskAttachment: vi.fn(),
    fetchTaskAttachmentBlob: vi.fn(),
}))

const mockedUpload = vi.mocked(uploadTaskAttachment)

const TASK_ID = '65b3f1f1f1f1f1f1f1f1f1f1'
const date = { year: 2024, month: 0, date: 10 }

const attachment = {
    _id: 'att1',
    name: 'spec.pdf',
    size: 1024,
    mimeType: 'application/pdf',
    uploadedAt: '2024-01-10T09:00:01.000Z',
}

/**
 * Stands in for the board column: it subscribes to the store, so every store
 * change re-renders it – which is exactly what used to throw away the dialog.
 */
const Column = ({ task }: { task: Task }) => {
    const containers = useAppSelector(
        (state) => state.calendar.containers[date.year][date.month][date.date]
    )
    const dispatch = useAppDispatch()
    const { editTaskDialog, openEditTask } = UseEditTask({
        container: containers[0].id,
        date,
        title: containers[0].title,
    })

    return (
        <div>
            <button onClick={() => openEditTask(task)}>open editor</button>
            <button onClick={() => dispatch(nextMonth())}>touch store</button>
            {editTaskDialog}
        </div>
    )
}

const renderColumn = (taskId = TASK_ID) => {
    const store = createStore()
    store.dispatch(createEmptyContainer({ date }))
    store.dispatch(
        addTaskToDate({
            date,
            title: 'write the report',
            start: '10:00',
            end: '12:00',
            priority: 'low',
        })
    )
    const containers =
        store.getState().calendar.containers[date.year][date.month][date.date]
    const task = { ...containers[0].tasks[0], id: taskId }

    render(
        <Provider store={store}>
            <ToastProvider>
                <Column task={task} />
            </ToastProvider>
        </Provider>
    )
    return { store, user: userEvent.setup(), task }
}

describe('attaching files while editing a task', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mockedUpload.mockResolvedValue({
            success: true,
            data: attachment,
            errors: null,
        })
        URL.createObjectURL = vi.fn(() => 'blob:preview-url')
        URL.revokeObjectURL = vi.fn()
    })

    it('uploads immediately, because the task already exists', async () => {
        const { user } = renderColumn()
        await user.click(screen.getByRole('button', { name: 'open editor' }))

        await user.upload(
            screen.getByTestId('attachments-input'),
            new File(['x'], 'spec.pdf', { type: 'application/pdf' })
        )

        await waitFor(() =>
            expect(mockedUpload).toHaveBeenCalledWith(
                TASK_ID,
                expect.any(File),
                expect.anything()
            )
        )
        expect(
            await screen.findByRole('button', { name: 'Remove spec.pdf' })
        ).toBeInTheDocument()
    })

    it('keeps the upload and the typed values when the store changes', async () => {
        let reportProgress: ((percent: number) => void) | undefined
        let finishUpload: (() => void) | undefined
        mockedUpload.mockImplementation(
            (_taskId, _file, options) =>
                new Promise((resolve) => {
                    reportProgress = options?.onProgress
                    finishUpload = () =>
                        resolve({
                            success: true,
                            data: attachment,
                            errors: null,
                        })
                })
        )

        const { user } = renderColumn()
        await user.click(screen.getByRole('button', { name: 'open editor' }))

        const title = screen.getByLabelText('title')
        await user.clear(title)
        await user.type(title, 'a new task title')

        await user.upload(
            screen.getByTestId('attachments-input'),
            new File(['x'], 'spec.pdf', { type: 'application/pdf' })
        )
        await waitFor(() => expect(reportProgress).toBeDefined())
        reportProgress?.(55)
        expect(
            await screen.findByRole('progressbar', { name: /uploading spec/i })
        ).toHaveAttribute('aria-valuenow', '55')

        // Anything that updates the store re-renders the column.
        await user.click(screen.getByRole('button', { name: 'touch store' }))

        expect(
            screen.getByRole('progressbar', { name: /uploading spec/i })
        ).toHaveAttribute('aria-valuenow', '55')
        expect(screen.getByLabelText('title')).toHaveValue('a new task title')

        finishUpload?.()
        expect(
            await screen.findByRole('button', { name: 'Remove spec.pdf' })
        ).toBeInTheDocument()
    })

    it('cannot attach to a task that has not been saved yet', async () => {
        // optimistic tasks carry a temporary id until the server replies
        const { user } = renderColumn('1718000000-abc12')
        await user.click(screen.getByRole('button', { name: 'open editor' }))

        expect(
            screen.getByRole('button', { name: /add files/i })
        ).toBeDisabled()
        expect(
            screen.getByText(/save the task first, then attach files/i)
        ).toBeInTheDocument()
        expect(mockedUpload).not.toHaveBeenCalled()
    })
})
