import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { setupWithStore } from '@/testUtils'
import { ToastProvider } from '@/components/toast/toastProvider'
import type { TaskAttachment } from '@/api/attachmentsApi'
import {
    deleteTaskAttachment,
    fetchTaskAttachmentBlob,
    uploadTaskAttachment,
} from '@/api/attachmentsApi'
import { MAX_ATTACHMENT_SIZE_BYTES } from '@/lib/attachment'
import AttachmentsField from '../attachmentsField'
import { useTaskAttachments } from '../useTaskAttachments'
import { resetAttachmentUrlCache } from '../attachmentUrlCache'

vi.mock('@/api/attachmentsApi', () => ({
    uploadTaskAttachment: vi.fn(),
    deleteTaskAttachment: vi.fn(),
    fetchTaskAttachmentBlob: vi.fn(),
}))

const mockedUpload = vi.mocked(uploadTaskAttachment)
const mockedDelete = vi.mocked(deleteTaskAttachment)
const mockedFetchBlob = vi.mocked(fetchTaskAttachmentBlob)

const TASK_ID = '65b3f1f1f1f1f1f1f1f1f1f1'
const date = { year: 2024, month: 0, date: 10 }

const savedAttachment = (
    overrides: Partial<TaskAttachment> = {}
): TaskAttachment => ({
    _id: 'a1',
    name: 'spec.pdf',
    size: 2048,
    mimeType: 'application/pdf',
    uploadedAt: '2024-01-10T10:00:00.000Z',
    ...overrides,
})

const makeFile = (name: string, size = 1024, type = 'application/pdf') => {
    const file = new File(['x'], name, { type })
    Object.defineProperty(file, 'size', { value: size })
    return file
}

/** Renders the field wired to the real hook, like the task dialogs do. */
const Harness = ({
    taskId,
    initialAttachments,
}: {
    taskId: string | null
    initialAttachments?: TaskAttachment[]
}) => {
    const controller = useTaskAttachments({ date, taskId, initialAttachments })
    return (
        <AttachmentsField
            controller={controller}
            taskId={taskId}
            disabled={false}
        />
    )
}

const renderField = (
    taskId: string | null = TASK_ID,
    initialAttachments: TaskAttachment[] = []
) =>
    setupWithStore(
        <ToastProvider>
            <Harness taskId={taskId} initialAttachments={initialAttachments} />
        </ToastProvider>
    )

const input = () => screen.getByTestId('attachments-input')

/**
 * `user.upload` filters files by the input's `accept` attribute, like a real
 * file picker does. Files can still arrive another way (drag & drop, or
 * picking "All files"), which is what the client-side check is for – so those
 * cases are simulated with a plain change event.
 */
const pickUnfiltered = (files: File[]) =>
    fireEvent.change(input(), { target: { files } })

describe('AttachmentsField', () => {
    beforeEach(() => {
        // image URLs are cached across renders; start every test cold
        resetAttachmentUrlCache()
        vi.clearAllMocks()
        mockedUpload.mockResolvedValue({
            success: true,
            data: savedAttachment(),
            errors: null,
        })
        URL.createObjectURL = vi.fn(() => 'blob:preview-url')
        URL.revokeObjectURL = vi.fn()
    })

    it('shows the limits and the current count', () => {
        renderField(TASK_ID, [savedAttachment()])

        expect(screen.getByText('(1/10)')).toBeInTheDocument()
        expect(
            screen.getByText(/up to 10 files, 25 mb each/i)
        ).toBeInTheDocument()
        expect(screen.getByText('spec.pdf')).toBeInTheDocument()
        expect(screen.getByText('2 KB')).toBeInTheDocument()
    })

    it('uploads a picked file and lists it when done', async () => {
        const { user } = renderField()

        await user.upload(input(), makeFile('notes.pdf'))

        await waitFor(() =>
            expect(mockedUpload).toHaveBeenCalledWith(
                TASK_ID,
                expect.any(File),
                expect.objectContaining({ onProgress: expect.any(Function) })
            )
        )
        expect(mockedUpload.mock.calls[0][1].name).toBe('notes.pdf')
        await waitFor(() =>
            expect(screen.getByText('(1/10)')).toBeInTheDocument()
        )
        // the stored attachment replaced the upload entry
        expect(screen.getByText('spec.pdf')).toBeInTheDocument()
        expect(
            screen.getByRole('button', { name: 'Remove spec.pdf' })
        ).toBeInTheDocument()
    })

    it('shows upload progress and clears it when the upload finishes', async () => {
        let reportProgress: ((percent: number) => void) | undefined
        let finishUpload: (() => void) | undefined
        mockedUpload.mockImplementation(
            (_taskId, _file, options) =>
                new Promise((resolve) => {
                    reportProgress = options?.onProgress
                    finishUpload = () =>
                        resolve({
                            success: true,
                            data: savedAttachment(),
                            errors: null,
                        })
                })
        )
        const { user } = renderField()

        await user.upload(input(), makeFile('notes.pdf'))
        await waitFor(() => expect(reportProgress).toBeDefined())

        reportProgress?.(42)

        const bar = await screen.findByRole('progressbar', {
            name: /uploading notes.pdf/i,
        })
        expect(bar).toHaveAttribute('aria-valuenow', '42')
        expect(screen.getByText(/uploading 42%/i)).toBeInTheDocument()
        expect(
            screen.getByRole('button', { name: 'Cancel upload of notes.pdf' })
        ).toBeInTheDocument()

        finishUpload?.()

        await waitFor(() =>
            expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
        )
        expect(screen.getByText('spec.pdf')).toBeInTheDocument()
    })

    it('rejects a file with an unsupported type without calling the API', async () => {
        renderField()

        pickUnfiltered([makeFile('page.html', 1024, 'text/html')])

        expect(await screen.findByRole('alert')).toHaveTextContent(
            /".html" files are not supported/i
        )
        expect(mockedUpload).not.toHaveBeenCalled()
        // also surfaced as a toast
        expect(
            screen.getAllByText(/"\.html" files are not supported/i).length
        ).toBeGreaterThan(1)
    })

    it('rejects a file above the size limit without calling the API', async () => {
        const { user } = renderField()

        await user.upload(
            input(),
            makeFile('big.pdf', MAX_ATTACHMENT_SIZE_BYTES + 1)
        )

        expect(await screen.findByRole('alert')).toHaveTextContent(
            /big.pdf is too large .* maximum size is 25 mb/i
        )
        expect(mockedUpload).not.toHaveBeenCalled()
    })

    it('refuses to add more than 10 files', async () => {
        const full = Array.from({ length: 10 }, (_, index) =>
            savedAttachment({ _id: `a${index}`, name: `file-${index}.pdf` })
        )
        renderField(TASK_ID, full)

        expect(screen.getByText('(10/10)')).toBeInTheDocument()
        expect(
            screen.getByRole('button', { name: /add files/i })
        ).toBeDisabled()
        expect(input()).toBeDisabled()
    })

    it('only accepts the files that still fit', async () => {
        const nine = Array.from({ length: 9 }, (_, index) =>
            savedAttachment({ _id: `a${index}`, name: `file-${index}.pdf` })
        )
        const { user } = renderField(TASK_ID, nine)

        await user.upload(input(), [
            makeFile('first.pdf'),
            makeFile('second.pdf'),
        ])

        await waitFor(() => expect(mockedUpload).toHaveBeenCalledTimes(1))
        expect(mockedUpload.mock.calls[0][1].name).toBe('first.pdf')
        expect(await screen.findByRole('alert')).toHaveTextContent(
            /only 1 more file can be added/i
        )
    })

    it('shows the server error and can retry a failed upload', async () => {
        mockedUpload.mockResolvedValueOnce({
            success: false,
            data: null,
            errors: { message: 'This file type is not supported.' },
        })
        const { user } = renderField()

        await user.upload(input(), makeFile('notes.pdf'))

        expect(await screen.findByRole('alert')).toHaveTextContent(
            'This file type is not supported.'
        )

        await user.click(screen.getByRole('button', { name: /retry/i }))

        await waitFor(() => expect(mockedUpload).toHaveBeenCalledTimes(2))
        await waitFor(() =>
            expect(screen.queryByRole('alert')).not.toBeInTheDocument()
        )
        expect(screen.getByText('spec.pdf')).toBeInTheDocument()
    })

    it('removes a failed upload from the list', async () => {
        mockedUpload.mockResolvedValue({
            success: false,
            data: null,
            errors: { message: 'Nope.' },
        })
        const { user } = renderField()

        await user.upload(input(), makeFile('notes.pdf'))
        await screen.findByRole('alert')

        await user.click(
            screen.getByRole('button', {
                name: 'Remove notes.pdf from the list',
            })
        )

        expect(screen.queryByText('notes.pdf')).not.toBeInTheDocument()
        expect(screen.getByText('(0/10)')).toBeInTheDocument()
    })

    it('deletes a stored attachment', async () => {
        mockedDelete.mockResolvedValue({
            success: true,
            data: savedAttachment(),
            errors: null,
        })
        const { user } = renderField(TASK_ID, [savedAttachment()])

        await user.click(
            screen.getByRole('button', { name: 'Remove spec.pdf' })
        )

        await waitFor(() =>
            expect(mockedDelete).toHaveBeenCalledWith(TASK_ID, 'a1')
        )
        await waitFor(() =>
            expect(screen.queryByText('spec.pdf')).not.toBeInTheDocument()
        )
    })

    it('keeps the attachment and warns when deleting fails', async () => {
        mockedDelete.mockResolvedValue({
            success: false,
            data: null,
            errors: { message: 'Could not delete.' },
        })
        const { user } = renderField(TASK_ID, [savedAttachment()])

        await user.click(
            screen.getByRole('button', { name: 'Remove spec.pdf' })
        )

        await waitFor(() =>
            expect(screen.getByText('Could not delete.')).toBeInTheDocument()
        )
        expect(screen.getByText('spec.pdf')).toBeInTheDocument()
    })

    describe('while the task does not exist yet', () => {
        it('queues the file instead of uploading it', async () => {
            const { user } = renderField(null)

            await user.upload(input(), makeFile('notes.pdf'))

            expect(
                await screen.findByText(/waiting for the task to be saved/i)
            ).toBeInTheDocument()
            expect(mockedUpload).not.toHaveBeenCalled()
            expect(screen.getByText('(1/10)')).toBeInTheDocument()
        })
    })

    describe('preview', () => {
        it('opens an image inline', async () => {
            mockedFetchBlob.mockResolvedValue({
                success: true,
                data: new Blob(['img'], { type: 'image/png' }),
                errors: null,
            })
            const image = savedAttachment({
                _id: 'img1',
                name: 'shot.png',
                mimeType: 'image/png',
            })
            const { user } = renderField(TASK_ID, [image])

            await user.click(screen.getByRole('button', { name: /preview/i }))

            await waitFor(() =>
                expect(mockedFetchBlob).toHaveBeenCalledWith(
                    TASK_ID,
                    'img1',
                    expect.anything()
                )
            )
            const preview = await screen.findByAltText('shot.png')
            expect(preview).toHaveAttribute('src', 'blob:preview-url')
        })

        it('opens a PDF in a reader frame with a download link', async () => {
            mockedFetchBlob.mockResolvedValue({
                success: true,
                data: new Blob(['%PDF-'], { type: 'application/pdf' }),
                errors: null,
            })
            const { user } = renderField(TASK_ID, [savedAttachment()])

            await user.click(screen.getByRole('button', { name: /preview/i }))

            const frame = await screen.findByTitle('spec.pdf preview')
            expect(frame).toHaveAttribute('src', 'blob:preview-url')
            expect(
                screen.getByRole('link', { name: /download/i })
            ).toHaveAttribute('download', 'spec.pdf')
        })

        it('previews a queued file straight from the browser', async () => {
            const { user } = renderField(null)
            await user.upload(input(), makeFile('local.png', 1024, 'image/png'))

            await user.click(screen.getByRole('button', { name: /preview/i }))

            expect(await screen.findByAltText('local.png')).toBeInTheDocument()
            // nothing to fetch: the file never left the browser
            expect(mockedFetchBlob).not.toHaveBeenCalled()
        })

        it('shows an error when the file cannot be loaded', async () => {
            mockedFetchBlob.mockResolvedValue({
                success: false,
                data: null,
                errors: { message: 'The file is no longer available.' },
            })
            const { user } = renderField(TASK_ID, [savedAttachment()])

            await user.click(screen.getByRole('button', { name: /preview/i }))

            const dialogAlert = await screen.findByRole('alert')
            expect(dialogAlert).toHaveTextContent(
                'The file is no longer available.'
            )
        })

        it('has no preview button for files it cannot display', () => {
            renderField(TASK_ID, [
                savedAttachment({
                    _id: 'z1',
                    name: 'bundle.zip',
                    mimeType: 'application/zip',
                }),
            ])

            const row = screen.getByText('bundle.zip').closest('li')!
            expect(
                within(row).queryByRole('button', { name: /preview/i })
            ).not.toBeInTheDocument()
        })
    })

    describe('thumbnails', () => {
        const image = savedAttachment({
            _id: 'img1',
            name: 'shot.png',
            mimeType: 'image/png',
        })

        beforeEach(() => {
            mockedFetchBlob.mockResolvedValue({
                success: true,
                data: new Blob(['img'], { type: 'image/png' }),
                errors: null,
            })
        })

        it('shows a small preview of a stored image', async () => {
            renderField(TASK_ID, [image])

            const thumbnail = await screen.findByAltText('shot.png thumbnail')
            expect(thumbnail).toHaveAttribute('src', 'blob:preview-url')
            expect(mockedFetchBlob).toHaveBeenCalledWith(
                TASK_ID,
                'img1',
                expect.anything()
            )
        })

        it('opens the full preview from the thumbnail without downloading again', async () => {
            const { user } = renderField(TASK_ID, [image])
            await screen.findByAltText('shot.png thumbnail')

            await user.click(
                screen.getByRole('button', { name: 'Open shot.png' })
            )

            expect(await screen.findByAltText('shot.png')).toHaveAttribute(
                'src',
                'blob:preview-url'
            )
            expect(mockedFetchBlob).toHaveBeenCalledTimes(1)
        })

        it('shows a type badge for PDFs, which open in the reader', async () => {
            mockedFetchBlob.mockResolvedValue({
                success: true,
                data: new Blob(['%PDF-'], { type: 'application/pdf' }),
                errors: null,
            })
            const { user } = renderField(TASK_ID, [savedAttachment()])

            const tile = screen.getByRole('button', { name: 'Open spec.pdf' })
            expect(tile).toHaveTextContent('PDF')
            // no download just to draw a badge
            expect(mockedFetchBlob).not.toHaveBeenCalled()

            await user.click(tile)
            expect(
                await screen.findByTitle('spec.pdf preview')
            ).toBeInTheDocument()
        })

        it('shows a plain badge for files that cannot be previewed', () => {
            renderField(TASK_ID, [
                savedAttachment({
                    _id: 'z1',
                    name: 'bundle.zip',
                    mimeType: 'application/zip',
                }),
            ])

            const row = screen.getByText('bundle.zip').closest('li')!
            expect(within(row).getByText('ZIP')).toBeInTheDocument()
            expect(
                within(row).queryByRole('button', { name: /open/i })
            ).not.toBeInTheDocument()
        })

        it('falls back to the badge when the image cannot be loaded', async () => {
            mockedFetchBlob.mockResolvedValue({
                success: false,
                data: null,
                errors: { message: 'The file is no longer available.' },
            })
            renderField(TASK_ID, [image])

            const row = screen.getByText('shot.png').closest('li')!
            expect(await within(row).findByText('PNG')).toBeInTheDocument()
            expect(
                screen.queryByAltText('shot.png thumbnail')
            ).not.toBeInTheDocument()
        })

        it('previews a queued image straight from the browser', async () => {
            const { user } = renderField(null)

            await user.upload(input(), makeFile('local.png', 1024, 'image/png'))

            expect(
                await screen.findByAltText('local.png thumbnail')
            ).toBeInTheDocument()
            expect(mockedFetchBlob).not.toHaveBeenCalled()
        })

        it('never reads a file that was refused', () => {
            renderField(null)
            const tooBig = makeFile(
                'huge.png',
                MAX_ATTACHMENT_SIZE_BYTES + 1,
                'image/png'
            )

            pickUnfiltered([tooBig])

            expect(URL.createObjectURL).not.toHaveBeenCalledWith(tooBig)
            const row = screen.getByText('huge.png').closest('li')!
            expect(within(row).getByText('PNG')).toBeInTheDocument()
        })
    })
})
