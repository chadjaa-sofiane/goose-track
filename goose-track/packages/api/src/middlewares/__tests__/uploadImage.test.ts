import { it, describe, expect } from 'bun:test'
import express from 'express'
import request from 'supertest'
import uploadImage from '../uploadImage'
import config from '@/configs/config'

// Minimal app: the middleware under test + an echo handler.
const app = express()
app.put('/upload', uploadImage('avatar'), (req, res) => {
    res.status(200).json({
        size: req.file?.size,
        mimetype: req.file?.mimetype,
    })
})

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2])

describe('uploadImage middleware', () => {
    it('accepts a single image within the size limit', async () => {
        const response = await request(app)
            .put('/upload')
            .attach('avatar', png, {
                filename: 'a.png',
                contentType: 'image/png',
            })

        expect(response.status).toBe(200)
        expect(response.body.size).toBe(png.length)
        expect(response.body.mimetype).toBe('image/png')
    })

    it('rejects files over the configured size limit with 413', async () => {
        const tooBig = Buffer.alloc(config.uploads.maxImageSizeBytes + 1, 1)
        const response = await request(app)
            .put('/upload')
            .attach('avatar', tooBig, {
                filename: 'big.png',
                contentType: 'image/png',
            })

        expect(response.status).toBe(413)
        expect(response.body.data).toBeNull()
        expect(response.body.errors.message).toMatch(/too large/i)
    })

    it('rejects non-image mime types with 415', async () => {
        const response = await request(app)
            .put('/upload')
            .attach('avatar', Buffer.from('hello'), {
                filename: 'notes.txt',
                contentType: 'text/plain',
            })

        expect(response.status).toBe(415)
        expect(response.body.errors.message).toMatch(/unsupported file type/i)
    })

    it('rejects SVG even though it is an image/* mime type', async () => {
        const response = await request(app)
            .put('/upload')
            .attach('avatar', Buffer.from('<svg></svg>'), {
                filename: 'logo.svg',
                contentType: 'image/svg+xml',
            })

        expect(response.status).toBe(415)
    })

    it('rejects requests without a file with 400', async () => {
        const response = await request(app)
            .put('/upload')
            .set('Content-Type', 'multipart/form-data; boundary=x')
            .send('--x--\r\n')

        expect(response.status).toBe(400)
        expect(response.body.errors.message).toMatch(/no file uploaded/i)
    })

    it('rejects a file sent under the wrong field name with 400', async () => {
        const response = await request(app)
            .put('/upload')
            .attach('picture', png, {
                filename: 'a.png',
                contentType: 'image/png',
            })

        expect(response.status).toBe(400)
        expect(response.body.errors.message).toMatch(/invalid upload/i)
    })
})
