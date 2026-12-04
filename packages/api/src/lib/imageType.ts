/**
 * Image types accepted for uploads. SVG is deliberately excluded: it can embed
 * scripts and the bucket serves files publicly.
 */
export const ALLOWED_IMAGE_TYPES = [
    'image/jpeg',
    'image/png',
    'image/gif',
    'image/webp',
] as const

export type AllowedImageType = (typeof ALLOWED_IMAGE_TYPES)[number]

export const IMAGE_EXTENSIONS: Record<AllowedImageType, string> = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/gif': 'gif',
    'image/webp': 'webp',
}

export const isAllowedImageType = (
    mimeType: string
): mimeType is AllowedImageType =>
    (ALLOWED_IMAGE_TYPES as readonly string[]).includes(mimeType)

const startsWith = (buffer: Uint8Array, bytes: number[], offset = 0) =>
    bytes.every((byte, index) => buffer[offset + index] === byte)

/**
 * Detects the real image type from the file's magic bytes, instead of trusting
 * the client-supplied Content-Type / file extension. Returns `null` when the
 * content is not one of the allowed image formats.
 */
export const detectImageType = (
    buffer: Uint8Array
): AllowedImageType | null => {
    if (buffer.length < 12) return null

    // JPEG: FF D8 FF
    if (startsWith(buffer, [0xff, 0xd8, 0xff])) return 'image/jpeg'

    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (startsWith(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
        return 'image/png'

    // GIF: "GIF87a" / "GIF89a"
    if (
        startsWith(buffer, [0x47, 0x49, 0x46, 0x38]) &&
        (buffer[4] === 0x37 || buffer[4] === 0x39) &&
        buffer[5] === 0x61
    )
        return 'image/gif'

    // WEBP: "RIFF" .... "WEBP"
    if (
        startsWith(buffer, [0x52, 0x49, 0x46, 0x46]) &&
        startsWith(buffer, [0x57, 0x45, 0x42, 0x50], 8)
    )
        return 'image/webp'

    return null
}
