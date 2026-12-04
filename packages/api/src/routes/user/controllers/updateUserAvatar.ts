import type { RequestHandler } from 'express'
import User from '@/models/user'
import { detectImageType, IMAGE_EXTENSIONS } from '@/lib/imageType'
import { deleteObject, uploadObject } from '@/lib/storage'

/**
 * PUT /api/v1/user/avatar  (multipart/form-data, field: `avatar`)
 *
 * Expects `uploadImage('avatar')` to have run before, so `req.file` holds the
 * image in memory. Verifies the real content type, stores the file in the
 * uploads bucket under a unique key, saves `avatarKey` / `avatarURL` on the
 * user and removes the previous avatar object (best-effort).
 */
export const updateUserAvatar: RequestHandler = async (req, res) => {
    const file = req.file
    const userId = req.user?._id

    if (!file || !userId) {
        return res.status(400).json({
            data: null,
            errors: { message: 'No file uploaded.' },
        })
    }

    // Never trust the declared mime type – sniff the actual bytes.
    const imageType = detectImageType(file.buffer)
    if (!imageType) {
        return res.status(415).json({
            data: null,
            errors: {
                message:
                    'The uploaded file is not a valid JPEG, PNG, GIF or WebP image.',
            },
        })
    }

    try {
        const current = await User.findById(userId).select('avatarKey')
        if (!current) {
            return res.status(404).json({
                data: null,
                errors: { message: 'User not found.' },
            })
        }

        const key = `avatars/${userId}/${crypto.randomUUID()}.${
            IMAGE_EXTENSIONS[imageType]
        }`
        const { url } = await uploadObject(key, file.buffer, imageType)

        const user = await User.findByIdAndUpdate(
            userId,
            { $set: { avatarKey: key, avatarURL: url } },
            { new: true }
        ).select('-password')

        const previousKey = current.avatarKey
        if (previousKey && previousKey !== key) {
            // Don't fail the request if cleaning up the old object fails.
            deleteObject(previousKey).catch((error) =>
                console.error(
                    `failed to delete previous avatar "${previousKey}":`,
                    error
                )
            )
        }

        return res.status(200).json({ errors: null, data: user })
    } catch (error) {
        console.error('avatar upload failed:', error)
        return res.status(502).json({
            data: null,
            errors: {
                message:
                    'Could not store the image. Please try again in a moment.',
            },
        })
    }
}
