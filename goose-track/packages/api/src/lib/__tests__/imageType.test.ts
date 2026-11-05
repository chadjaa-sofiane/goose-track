import { it, describe, expect } from 'bun:test'
import { detectImageType, isAllowedImageType } from '../imageType'

const pad = (bytes: number[], length = 16) =>
    new Uint8Array([...bytes, ...new Array(length - bytes.length).fill(0)])

describe('detectImageType', () => {
    it('detects JPEG', () => {
        expect(detectImageType(pad([0xff, 0xd8, 0xff, 0xe0]))).toBe(
            'image/jpeg'
        )
    })

    it('detects PNG', () => {
        expect(
            detectImageType(
                pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
            )
        ).toBe('image/png')
    })

    it('detects GIF (87a and 89a)', () => {
        expect(detectImageType(pad([...Buffer.from('GIF87a')]))).toBe(
            'image/gif'
        )
        expect(detectImageType(pad([...Buffer.from('GIF89a')]))).toBe(
            'image/gif'
        )
        expect(detectImageType(pad([...Buffer.from('GIF99a')]))).toBeNull()
    })

    it('detects WebP', () => {
        const webp = pad([
            ...Buffer.from('RIFF'),
            0x00,
            0x00,
            0x00,
            0x00,
            ...Buffer.from('WEBP'),
        ])
        expect(detectImageType(webp)).toBe('image/webp')
        // RIFF container that is not WebP (e.g. WAV)
        expect(
            detectImageType(
                pad([
                    ...Buffer.from('RIFF'),
                    0,
                    0,
                    0,
                    0,
                    ...Buffer.from('WAVE'),
                ])
            )
        ).toBeNull()
    })

    it('rejects non-image content, SVG and too-short buffers', () => {
        expect(detectImageType(Buffer.from('<svg xmlns="x"></svg>'))).toBeNull()
        expect(detectImageType(Buffer.from('%PDF-1.4 hello world'))).toBeNull()
        expect(detectImageType(new Uint8Array([0xff, 0xd8, 0xff]))).toBeNull()
        expect(detectImageType(new Uint8Array())).toBeNull()
    })
})

describe('isAllowedImageType', () => {
    it('accepts only the allow-listed mime types', () => {
        expect(isAllowedImageType('image/png')).toBe(true)
        expect(isAllowedImageType('image/webp')).toBe(true)
        expect(isAllowedImageType('image/svg+xml')).toBe(false)
        expect(isAllowedImageType('application/pdf')).toBe(false)
        expect(isAllowedImageType('')).toBe(false)
    })
})
