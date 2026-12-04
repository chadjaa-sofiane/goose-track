/**
 * Client-side rules for task attachments. They mirror the API
 * (packages/api/src/lib/attachmentType.ts, UPLOAD_MAX_ATTACHMENT_SIZE_MB and
 * uploads.maxAttachmentsPerTask) so the user gets instant feedback, but the
 * server always re-validates – including the real file content, which the
 * browser cannot check.
 */

export const ALLOWED_ATTACHMENT_EXTENSIONS = [
    'jpg',
    'jpeg',
    'png',
    'gif',
    'webp',
    'pdf',
    'txt',
    'md',
    'markdown',
    'csv',
    'docx',
    'xlsx',
    'pptx',
    'doc',
    'xls',
    'ppt',
    'zip',
] as const

/** Value for the file input's `accept` attribute. */
export const ACCEPTED_ATTACHMENT_INPUT = ALLOWED_ATTACHMENT_EXTENSIONS.map(
    (extension) => `.${extension}`
).join(',')

export const MAX_ATTACHMENTS_PER_TASK = 10

const parsePositiveNumber = (value: unknown, fallback: number) => {
    const parsed = Number(value)
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

export const MAX_ATTACHMENT_SIZE_MB = parsePositiveNumber(
    import.meta.env.VITE_UPLOAD_MAX_ATTACHMENT_SIZE_MB,
    25
)

export const MAX_ATTACHMENT_SIZE_BYTES = MAX_ATTACHMENT_SIZE_MB * 1024 * 1024

/** Lower-cased extension without the dot, or '' when there is none. */
export const getFileExtension = (fileName: string) => {
    const base = fileName.split(/[\\/]/).pop() ?? ''
    const dot = base.lastIndexOf('.')
    return dot > 0 ? base.slice(dot + 1).toLowerCase() : ''
}

export const isAllowedAttachmentName = (fileName: string) =>
    (ALLOWED_ATTACHMENT_EXTENSIONS as readonly string[]).includes(
        getFileExtension(fileName)
    )

export const formatFileSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
    const mb = bytes / (1024 * 1024)
    return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`
}

/**
 * Validates a picked file.
 *
 * @returns an error message to show, or `null` when the file is acceptable.
 */
export const validateAttachmentFile = (
    file: File,
    maxSizeBytes = MAX_ATTACHMENT_SIZE_BYTES
): string | null => {
    if (!isAllowedAttachmentName(file.name)) {
        const extension = getFileExtension(file.name)
        return `${file.name}: ${
            extension
                ? `".${extension}" files are`
                : 'files without an extension are'
        } not supported. Allowed: ${ACCEPTED_ATTACHMENT_INPUT.split(',').join(
            ', '
        )}.`
    }
    if (file.size === 0) {
        return `${file.name} is empty.`
    }
    if (file.size > maxSizeBytes) {
        return `${file.name} is too large (${formatFileSize(
            file.size
        )}). Maximum size is ${formatFileSize(maxSizeBytes)}.`
    }
    return null
}

/**
 * How many of `count` newly picked files still fit on the task.
 *
 * @returns the number of files to accept and, when some don't fit, the message
 * explaining why.
 */
export const fitAttachments = (currentCount: number, count: number) => {
    const free = Math.max(0, MAX_ATTACHMENTS_PER_TASK - currentCount)
    if (count <= free) return { accepted: count, error: null }
    return {
        accepted: free,
        error:
            free === 0
                ? `A task can have at most ${MAX_ATTACHMENTS_PER_TASK} attachments. Remove one before adding another.`
                : `A task can have at most ${MAX_ATTACHMENTS_PER_TASK} attachments – only ${free} more ${
                      free === 1 ? 'file' : 'files'
                  } can be added.`,
    }
}

/** Files the UI can show inline (image preview / PDF reader). */
export const isPreviewableImage = (mimeTypeOrName: string) =>
    /^image\/(jpeg|png|gif|webp)$/.test(mimeTypeOrName) ||
    ['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(
        getFileExtension(mimeTypeOrName)
    )

export const isPreviewablePdf = (mimeTypeOrName: string) =>
    mimeTypeOrName === 'application/pdf' ||
    getFileExtension(mimeTypeOrName) === 'pdf'

export const canPreview = (mimeTypeOrName: string) =>
    isPreviewableImage(mimeTypeOrName) || isPreviewablePdf(mimeTypeOrName)
