import type { RequestHandler } from 'express'
import config from '@/configs/config'
import { ALLOWED_IMAGE_TYPES, isAllowedImageType } from '@/lib/imageType'
import uploadFile from './uploadFile'

/**
 * Single image upload (profile pictures) on top of `uploadFile`:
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
const uploadImage = (fieldName: string): RequestHandler =>
    uploadFile({
        fieldName,
        maxSizeBytes: config.uploads.maxImageSizeBytes,
        accept: (file) => isAllowedImageType(file.mimetype),
        unsupportedMessage: `Unsupported file type. Allowed types: ${ALLOWED_IMAGE_TYPES.join(
            ', '
        )}`,
        label: 'Image',
    })

export default uploadImage
