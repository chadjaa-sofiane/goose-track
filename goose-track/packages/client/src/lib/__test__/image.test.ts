import { describe, expect, it } from 'vitest'
import {
    ACCEPTED_IMAGE_INPUT,
    MAX_IMAGE_SIZE_BYTES,
    validateImageFile,
} from '../image'

const makeFile = (size: number, type: string, name = 'file') =>
    new File([new Uint8Array(size)], name, { type })

describe('validateImageFile', () => {
    it('accepts allowed image types within the size limit', () => {
        expect(validateImageFile(makeFile(10, 'image/png'))).toBeNull()
        expect(validateImageFile(makeFile(10, 'image/jpeg'))).toBeNull()
        expect(validateImageFile(makeFile(10, 'image/gif'))).toBeNull()
        expect(validateImageFile(makeFile(10, 'image/webp'))).toBeNull()
        expect(
            validateImageFile(makeFile(MAX_IMAGE_SIZE_BYTES, 'image/png'))
        ).toBeNull()
    })

    it('rejects non-image and SVG files', () => {
        expect(validateImageFile(makeFile(10, 'application/pdf'))).toMatch(
            /only jpeg, png, gif or webp/i
        )
        expect(validateImageFile(makeFile(10, 'image/svg+xml'))).toMatch(
            /only jpeg, png, gif or webp/i
        )
        expect(validateImageFile(makeFile(10, ''))).toMatch(/only/i)
    })

    it('rejects files over the size limit and reports the limit', () => {
        const message = validateImageFile(
            makeFile(MAX_IMAGE_SIZE_BYTES + 1, 'image/png')
        )
        expect(message).toMatch(/too large/i)
        expect(message).toMatch(/maximum size is/i)
    })

    it('respects a custom limit', () => {
        expect(
            validateImageFile(
                makeFile(2 * 1024 * 1024, 'image/png'),
                1024 * 1024
            )
        ).toMatch(/2 MB.*1 MB/)
    })

    it('rejects empty files', () => {
        expect(validateImageFile(makeFile(0, 'image/png'))).toMatch(/empty/i)
    })

    it('exposes an accept attribute covering exactly the allowed types', () => {
        expect(ACCEPTED_IMAGE_INPUT.split(',')).toEqual([
            'image/jpeg',
            'image/png',
            'image/gif',
            'image/webp',
        ])
    })
})
