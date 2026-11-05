import multer, { MulterError } from 'multer'
import type { RequestHandler } from 'express'
import config from '@/configs/config'
import { ALLOWED_IMAGE_TYPES, isAllowedImageType } from '@/lib/imageType'

export class UnsupportedImageTypeError extends Error {
    constructor() {
        super(
            `Unsupported file type. Allowed types: ${ALLOWED_IMAGE_TYPES.join(
                ', '
            )}`
        )
        this.name = 'UnsupportedImageTypeError'
    }
}

const formatBytes = (bytes: number) =>
    bytes >= 1024 * 1024
        ? `${Math.round((bytes / (1024 * 1024)) * 10) / 10} MB`
        : `${Math.round(bytes / 1024)} KB`

/**
 * Parses a single-file `multipart/form-data` upload into `req.file` (kept in
 * memory – images are small and go straight to object storage).
 *
 * - rejects files above `config.uploads.maxImageSizeBytes` with 413
 * - rejects anything that isn't an allowed image mime type with 415
 * - rejects a missing file with 400
 *
 * The declared mime type is only a first cheap check; the controller verifies
 * the real content via magic bytes afterwards.
 *
 * @param fieldName - the multipart field holding the file
 */
const uploadImage = (fieldName: string): RequestHandler => {
    const parse = multer({
        storage: multer.memoryStorage(),
        limits: {
            fileSize: config.uploads.maxImageSizeBytes,
            files: 1,
            fields: 0,
        },
        fileFilter: (_req, file, callback) => {
            if (!isAllowedImageType(file.mimetype)) {
                return callback(new UnsupportedImageTypeError())
            }
            callback(null, true)
        },
    }).single(fieldName)

    return (req, res, next) => {
        parse(req, res, (error: unknown) => {
            if (error instanceof UnsupportedImageTypeError) {
                return res.status(415).json({
                    data: null,
                    errors: { message: error.message },
                })
            }
            if (error instanceof MulterError) {
                if (error.code === 'LIMIT_FILE_SIZE') {
                    return res.status(413).json({
                        data: null,
                        errors: {
                            message: `Image is too large. Maximum size is ${formatBytes(
                                config.uploads.maxImageSizeBytes
                            )}.`,
                        },
                    })
                }
                return res.status(400).json({
                    data: null,
                    errors: {
                        message: `Invalid upload: expected a single file in the "${fieldName}" field.`,
                    },
                })
            }
            if (error) {
                return next(error)
            }
            if (!req.file) {
                return res.status(400).json({
                    data: null,
                    errors: {
                        message: `No file uploaded. Send an image in the "${fieldName}" field.`,
                    },
                })
            }
            return next()
        })
    }
}

export default uploadImage
