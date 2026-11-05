/**
 * Client-side rules for profile image uploads. They mirror the API's rules
 * (packages/api/src/lib/imageType.ts + UPLOAD_MAX_IMAGE_SIZE_MB) so users get
 * instant feedback, but the server always re-validates.
 */

export const ALLOWED_IMAGE_TYPES = [
    'image/jpeg',
    'image/png',
    'image/gif',
    'image/webp',
] as const

/** Value for the file input's `accept` attribute. */
export const ACCEPTED_IMAGE_INPUT = ALLOWED_IMAGE_TYPES.join(',')

const parsePositiveNumber = (value: unknown, fallback: number) => {
    const parsed = Number(value)
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

export const MAX_IMAGE_SIZE_MB = parsePositiveNumber(
    import.meta.env.VITE_UPLOAD_MAX_IMAGE_SIZE_MB,
    5
)

export const MAX_IMAGE_SIZE_BYTES = MAX_IMAGE_SIZE_MB * 1024 * 1024

const formatMb = (mb: number) =>
    Number.isInteger(mb) ? `${mb} MB` : `${mb.toFixed(1)} MB`

/**
 * Validates a file picked by the user.
 *
 * @returns an error message to show, or `null` when the file is acceptable.
 */
export const validateImageFile = (
    file: File,
    maxSizeBytes = MAX_IMAGE_SIZE_BYTES
): string | null => {
    if (!(ALLOWED_IMAGE_TYPES as readonly string[]).includes(file.type)) {
        return 'Only JPEG, PNG, GIF or WebP images are allowed.'
    }
    if (file.size > maxSizeBytes) {
        return `Image is too large (${formatMb(
            file.size / (1024 * 1024)
        )}). Maximum size is ${formatMb(maxSizeBytes / (1024 * 1024))}.`
    }
    if (file.size === 0) {
        return 'The selected file is empty.'
    }
    return null
}
