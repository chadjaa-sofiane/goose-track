import multer, { MulterError } from 'multer'
import type { RequestHandler } from 'express'

/** Raised by the file filter when the declared type/name is not accepted. */
export class UnsupportedFileTypeError extends Error {
    constructor(message: string) {
        super(message)
        this.name = 'UnsupportedFileTypeError'
    }
}

export const formatBytes = (bytes: number) =>
    bytes >= 1024 * 1024
        ? `${Math.round((bytes / (1024 * 1024)) * 10) / 10} MB`
        : `${Math.round(bytes / 1024)} KB`

export interface UploadFileOptions {
    /** The multipart field holding the file. */
    fieldName: string
    /** Max accepted size in bytes (413 above it). */
    maxSizeBytes: number
    /**
     * Cheap first check on what the client *declares* (mime type and file
     * name). Runs before the file is buffered. The real content must still be
     * verified by the handler (magic bytes) – never trust this alone.
     */
    accept: (file: { mimetype: string; originalname: string }) => boolean
    /** Message for 415 responses when `accept` returns false. */
    unsupportedMessage: string
    /** What the file is called in messages, e.g. "Image" or "File". */
    label?: string
}

/**
 * Parses a single-file `multipart/form-data` upload into `req.file` (kept in
 * memory, then sent straight to object storage).
 *
 * - rejects files above `maxSizeBytes` with 413
 * - rejects files `accept` doesn't like with 415
 * - rejects extra files / a wrong field name with 400
 * - rejects a missing file with 400
 *
 * Error responses use the API's `{ success, data, errors: { message } }` shape.
 * Run authentication (and any ownership check) *before* this middleware so
 * unauthorised requests never make the server buffer a file.
 */
const uploadFile = ({
    fieldName,
    maxSizeBytes,
    accept,
    unsupportedMessage,
    label = 'File',
}: UploadFileOptions): RequestHandler => {
    const parse = multer({
        storage: multer.memoryStorage(),
        // Browsers send UTF-8 file names; busboy's default (latin1) would turn
        // e.g. "résumé.pdf" into mojibake in `originalname`.
        defParamCharset: 'utf8',
        limits: {
            fileSize: maxSizeBytes,
            files: 1,
            fields: 0,
        },
        fileFilter: (_req, file, callback) => {
            if (!accept(file)) {
                return callback(
                    new UnsupportedFileTypeError(unsupportedMessage)
                )
            }
            callback(null, true)
        },
    }).single(fieldName)

    const fail = (
        res: Parameters<RequestHandler>[1],
        status: number,
        message: string
    ) =>
        res
            .status(status)
            .json({ success: false, data: null, errors: { message } })

    return (req, res, next) => {
        parse(req, res, (error: unknown) => {
            if (error instanceof UnsupportedFileTypeError) {
                return fail(res, 415, error.message)
            }
            if (error instanceof MulterError) {
                if (error.code === 'LIMIT_FILE_SIZE') {
                    return fail(
                        res,
                        413,
                        `${label} is too large. Maximum size is ${formatBytes(
                            maxSizeBytes
                        )}.`
                    )
                }
                return fail(
                    res,
                    400,
                    `Invalid upload: expected a single file in the "${fieldName}" field.`
                )
            }
            if (error) {
                return next(error)
            }
            if (!req.file) {
                return fail(
                    res,
                    400,
                    `No file uploaded. Send the ${label.toLowerCase()} in the "${fieldName}" field.`
                )
            }
            return next()
        })
    }
}

export default uploadFile
