import { describe, it, expect } from 'vitest'
import {
    ACCEPTED_ATTACHMENT_INPUT,
    MAX_ATTACHMENTS_PER_TASK,
    MAX_ATTACHMENT_SIZE_BYTES,
    canPreview,
    fitAttachments,
    formatFileSize,
    getFileExtension,
    isAllowedAttachmentName,
    isPreviewableImage,
    isPreviewablePdf,
    validateAttachmentFile,
} from '../attachment'

const file = (name: string, size: number, type = '') => {
    const blob = new File([new Uint8Array(size)], name, { type })
    // jsdom keeps the real size, but be explicit for big fixtures
    Object.defineProperty(blob, 'size', { value: size })
    return blob
}

describe('attachment rules', () => {
    it('accepts the same extensions as the API', () => {
        expect(ACCEPTED_ATTACHMENT_INPUT).toBe(
            '.jpg,.jpeg,.png,.gif,.webp,.pdf,.txt,.md,.markdown,.csv,.docx,.xlsx,.pptx,.doc,.xls,.ppt,.zip'
        )
        expect(isAllowedAttachmentName('report.PDF')).toBe(true)
        expect(isAllowedAttachmentName('page.html')).toBe(false)
        expect(isAllowedAttachmentName('logo.svg')).toBe(false)
        expect(isAllowedAttachmentName('README')).toBe(false)
        expect(getFileExtension('a/b.tar.zip')).toBe('zip')
    })

    it('accepts a valid file', () => {
        expect(validateAttachmentFile(file('spec.pdf', 1024))).toBeNull()
    })

    it('explains why a file type is refused', () => {
        const message = validateAttachmentFile(file('page.html', 10))
        expect(message).toContain('page.html')
        expect(message).toContain('".html" files are not supported')
        expect(message).toContain('.pdf')
    })

    it('refuses files without an extension', () => {
        expect(validateAttachmentFile(file('README', 10))).toContain(
            'files without an extension'
        )
    })

    it('refuses files above the size limit, with both sizes', () => {
        const message = validateAttachmentFile(
            file('big.pdf', MAX_ATTACHMENT_SIZE_BYTES + 1)
        )
        expect(message).toContain('big.pdf is too large')
        expect(message).toContain('Maximum size is 25 MB')
    })

    it('refuses empty files', () => {
        expect(validateAttachmentFile(file('empty.txt', 0))).toContain(
            'is empty'
        )
    })

    it('limits the number of files per task', () => {
        expect(fitAttachments(0, 3)).toEqual({ accepted: 3, error: null })
        expect(fitAttachments(MAX_ATTACHMENTS_PER_TASK, 1)).toMatchObject({
            accepted: 0,
        })
        expect(fitAttachments(MAX_ATTACHMENTS_PER_TASK, 1).error).toContain(
            'at most 10 attachments'
        )

        const partial = fitAttachments(8, 3)
        expect(partial.accepted).toBe(2)
        expect(partial.error).toContain('only 2 more files')

        expect(fitAttachments(9, 2).error).toContain('only 1 more file can')
    })

    it('formats sizes', () => {
        expect(formatFileSize(512)).toBe('512 B')
        expect(formatFileSize(2048)).toBe('2 KB')
        expect(formatFileSize(1.5 * 1024 * 1024)).toBe('1.5 MB')
        expect(formatFileSize(25 * 1024 * 1024)).toBe('25 MB')
    })

    it('knows what can be previewed inline', () => {
        expect(isPreviewableImage('image/png')).toBe(true)
        expect(isPreviewableImage('photo.JPG')).toBe(true)
        expect(isPreviewablePdf('application/pdf')).toBe(true)
        expect(isPreviewablePdf('spec.pdf')).toBe(true)
        expect(canPreview('application/zip')).toBe(false)
        expect(canPreview('notes.md')).toBe(false)
    })
})
