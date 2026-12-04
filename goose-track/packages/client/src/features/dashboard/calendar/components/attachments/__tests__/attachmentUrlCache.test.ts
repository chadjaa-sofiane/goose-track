import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fetchTaskAttachmentBlob } from '@/api/attachmentsApi'
import {
    acquireAttachmentUrl,
    resetAttachmentUrlCache,
} from '../attachmentUrlCache'

vi.mock('@/api/attachmentsApi', () => ({
    uploadTaskAttachment: vi.fn(),
    deleteTaskAttachment: vi.fn(),
    fetchTaskAttachmentBlob: vi.fn(),
}))

const mockedFetch = vi.mocked(fetchTaskAttachmentBlob)
const nextTick = () => new Promise((resolve) => setTimeout(resolve, 5))

describe('attachmentUrlCache', () => {
    let urlCounter = 0

    beforeEach(() => {
        resetAttachmentUrlCache()
        vi.clearAllMocks()
        urlCounter = 0
        URL.createObjectURL = vi.fn(() => `blob:url-${++urlCounter}`)
        URL.revokeObjectURL = vi.fn()
        mockedFetch.mockResolvedValue({
            success: true,
            data: new Blob(['img']),
            errors: null,
        })
    })

    it('downloads a file once for every consumer showing it', async () => {
        const thumbnail = acquireAttachmentUrl('t1', 'a1')
        const preview = acquireAttachmentUrl('t1', 'a1')

        expect(await thumbnail.promise).toEqual({ url: 'blob:url-1' })
        expect(await preview.promise).toEqual({ url: 'blob:url-1' })
        expect(mockedFetch).toHaveBeenCalledTimes(1)
    })

    it('keeps the URL while anyone uses it and revokes it after the last release', async () => {
        const a = acquireAttachmentUrl('t1', 'a1')
        const b = acquireAttachmentUrl('t1', 'a1')
        await a.promise

        a.release()
        await nextTick()
        expect(URL.revokeObjectURL).not.toHaveBeenCalled()

        b.release()
        await nextTick()
        expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:url-1')

        // released for good: the next consumer downloads again
        await acquireAttachmentUrl('t1', 'a1').promise
        expect(mockedFetch).toHaveBeenCalledTimes(2)
    })

    it('reuses the entry when released and re-acquired right away (StrictMode remount)', async () => {
        const first = acquireAttachmentUrl('t1', 'a1')
        await first.promise
        first.release()
        const second = acquireAttachmentUrl('t1', 'a1')
        await nextTick()

        expect(await second.promise).toEqual({ url: 'blob:url-1' })
        expect(mockedFetch).toHaveBeenCalledTimes(1)
        expect(URL.revokeObjectURL).not.toHaveBeenCalled()
    })

    it('ignores a second release from the same consumer', async () => {
        const a = acquireAttachmentUrl('t1', 'a1')
        const b = acquireAttachmentUrl('t1', 'a1')
        await a.promise

        a.release()
        a.release() // must not release b's reference too
        await nextTick()

        expect(URL.revokeObjectURL).not.toHaveBeenCalled()
        b.release()
    })

    it('does not cache failures, so a later attempt downloads again', async () => {
        mockedFetch.mockResolvedValueOnce({
            success: false,
            data: null,
            errors: { message: 'The file is no longer available.' },
        })

        const failed = acquireAttachmentUrl('t1', 'a1')
        expect(await failed.promise).toEqual({
            error: 'The file is no longer available.',
        })

        const retry = acquireAttachmentUrl('t1', 'a1')
        expect(await retry.promise).toEqual({ url: 'blob:url-1' })
        expect(mockedFetch).toHaveBeenCalledTimes(2)
    })

    it('aborts a download nobody waits for anymore, without creating a URL', async () => {
        let signal: AbortSignal | undefined
        let finish: (() => void) | undefined
        mockedFetch.mockImplementationOnce(
            (_taskId, _attachmentId, options) =>
                new Promise((resolve) => {
                    signal = options?.signal
                    finish = () =>
                        resolve({
                            success: true,
                            data: new Blob(['late']),
                            errors: null,
                        })
                })
        )

        const pending = acquireAttachmentUrl('t1', 'a1')
        pending.release()
        await nextTick()
        expect(signal?.aborted).toBe(true)

        finish?.()
        expect(await pending.promise).toEqual({ error: 'Cancelled.' })
        expect(URL.createObjectURL).not.toHaveBeenCalled()
    })

    it('keeps different attachments apart', async () => {
        await acquireAttachmentUrl('t1', 'a1').promise
        await acquireAttachmentUrl('t1', 'a2').promise
        await acquireAttachmentUrl('t2', 'a1').promise

        expect(mockedFetch).toHaveBeenCalledTimes(3)
    })
})
