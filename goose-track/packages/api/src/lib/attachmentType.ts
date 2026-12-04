import { detectImageType } from './imageType'

/**
 * File types accepted as task attachments, keyed by file extension.
 *
 * Why the extension and not the declared mime type: browsers are inconsistent
 * (".md" often arrives as "" or "application/octet-stream", ".csv" as
 * "application/vnd.ms-excel" on Windows), so the extension picks the *expected*
 * type and the content is then verified against it (`detectAttachmentType`).
 * The stored/served Content-Type always comes from this table, never from the
 * client.
 *
 * Deliberately excluded: HTML, SVG, XML, JS and anything else a browser might
 * render or execute. Downloads are additionally served as `attachment` with
 * `nosniff`, so even a mislabelled file is never rendered inline.
 */

type Verifier = (buffer: Buffer) => boolean

const startsWith = (buffer: Buffer, bytes: number[], offset = 0) =>
    buffer.length >= offset + bytes.length &&
    bytes.every((byte, index) => buffer[offset + index] === byte)

/** ZIP container: local file header, or the end record of an empty archive. */
const isZip: Verifier = (buffer) =>
    startsWith(buffer, [0x50, 0x4b, 0x03, 0x04]) ||
    startsWith(buffer, [0x50, 0x4b, 0x05, 0x06])

/** OLE2 compound file: legacy .doc / .xls / .ppt. */
const isOle: Verifier = (buffer) =>
    startsWith(buffer, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])

/** "%PDF-" within the first KB (readers tolerate a little leading junk). */
const isPdf: Verifier = (buffer) =>
    buffer.subarray(0, 1024).includes(Buffer.from('%PDF-'))

const utf8 = new TextDecoder('utf-8', { fatal: true })

/** Plain UTF-8 text: decodes strictly and contains no NUL bytes. */
const isUtf8Text: Verifier = (buffer) => {
    if (buffer.includes(0)) return false
    try {
        utf8.decode(buffer)
        return true
    } catch {
        return false
    }
}

const isImage =
    (mimeType: string): Verifier =>
    (buffer) =>
        detectImageType(buffer) === mimeType

interface AttachmentTypeDef {
    mimeType: string
    verify: Verifier
}

const ATTACHMENT_TYPES: Record<string, AttachmentTypeDef> = {
    // images
    jpg: { mimeType: 'image/jpeg', verify: isImage('image/jpeg') },
    jpeg: { mimeType: 'image/jpeg', verify: isImage('image/jpeg') },
    png: { mimeType: 'image/png', verify: isImage('image/png') },
    gif: { mimeType: 'image/gif', verify: isImage('image/gif') },
    webp: { mimeType: 'image/webp', verify: isImage('image/webp') },
    // documents
    pdf: { mimeType: 'application/pdf', verify: isPdf },
    txt: { mimeType: 'text/plain', verify: isUtf8Text },
    md: { mimeType: 'text/markdown', verify: isUtf8Text },
    markdown: { mimeType: 'text/markdown', verify: isUtf8Text },
    csv: { mimeType: 'text/csv', verify: isUtf8Text },
    // Microsoft Office (OOXML is a ZIP container, legacy formats are OLE2)
    docx: {
        mimeType:
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        verify: isZip,
    },
    xlsx: {
        mimeType:
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        verify: isZip,
    },
    pptx: {
        mimeType:
            'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        verify: isZip,
    },
    doc: { mimeType: 'application/msword', verify: isOle },
    xls: { mimeType: 'application/vnd.ms-excel', verify: isOle },
    ppt: { mimeType: 'application/vnd.ms-powerpoint', verify: isOle },
    // archives
    zip: { mimeType: 'application/zip', verify: isZip },
}

export const ALLOWED_ATTACHMENT_EXTENSIONS = Object.keys(ATTACHMENT_TYPES)

/** Lower-cased extension without the dot, or '' when there is none. */
export const getExtension = (fileName: string) => {
    const base = fileName.split(/[\\/]/).pop() ?? ''
    const dot = base.lastIndexOf('.')
    return dot > 0 ? base.slice(dot + 1).toLowerCase() : ''
}

/** Cheap pre-check on the declared file name (before buffering the upload). */
export const isAllowedAttachmentName = (fileName: string) =>
    Object.hasOwn(ATTACHMENT_TYPES, getExtension(fileName))

export interface DetectedAttachmentType {
    extension: string
    mimeType: string
}

/**
 * Returns the canonical type for the file when its extension is allowed *and*
 * its content matches that type; `null` otherwise.
 */
export const detectAttachmentType = (
    fileName: string,
    buffer: Buffer
): DetectedAttachmentType | null => {
    const extension = getExtension(fileName)
    if (!Object.hasOwn(ATTACHMENT_TYPES, extension)) return null
    const { mimeType, verify } = ATTACHMENT_TYPES[extension]
    return verify(buffer) ? { extension, mimeType } : null
}

const MAX_NAME_LENGTH = 200

/**
 * Makes a client-supplied file name safe to store and to echo back in a
 * Content-Disposition header: no directory parts, no control characters,
 * Unicode-normalised, bounded length (keeping the extension).
 */
export const sanitizeFileName = (fileName: string, extension: string) => {
    let name = (fileName.split(/[\\/]/).pop() ?? '')
        .normalize('NFC')
        // eslint-disable-next-line no-control-regex
        .replace(/[\u0000-\u001f\u007f]/g, '')
        .trim()

    if (!name || name.startsWith('.')) name = `attachment.${extension}`

    if (name.length > MAX_NAME_LENGTH) {
        const suffix = `.${extension}`
        name = name.slice(0, MAX_NAME_LENGTH - suffix.length).trimEnd() + suffix
    }
    return name
}
