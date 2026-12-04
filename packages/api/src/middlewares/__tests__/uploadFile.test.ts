import { it, describe, expect } from 'bun:test'
import express from 'express'
import request from 'supertest'
import uploadFile from '../uploadFile'

const MAX = 64

// Minimal app: the middleware under test + an echo handler.
const app = express()
app.post(
    '/upload',
    uploadFile({
        fieldName: 'file',
        maxSizeBytes: MAX,
        accept: (file) => file.originalname.endsWith('.pdf'),
        unsupportedMessage: 'Only PDFs, please.',
    }),
    (req, res) => {
        res.status(200).json({
            size: req.file?.size,
            originalname: req.file?.originalname,
        })
    }
)

describe('uploadFile middleware', () => {
    it('accepts a file the `accept` callback allows', async () => {
        const response = await request(app)
            .post('/upload')
            .attach('file', Buffer.from('%PDF-1.7'), 'report.pdf')

        expect(response.status).toBe(200)
        expect(response.body).toEqual({ size: 8, originalname: 'report.pdf' })
    })

    it('keeps non-ASCII (UTF-8) file names intact', async () => {
        const response = await request(app)
            .post('/upload')
            .attach('file', Buffer.from('%PDF-1.7'), 'résumé 日本.pdf')

        expect(response.status).toBe(200)
        expect(response.body.originalname).toBe('résumé 日本.pdf')
    })

    it('rejects what `accept` refuses with 415 and the configured message', async () => {
        const response = await request(app)
            .post('/upload')
            .attach('file', Buffer.from('hi'), 'notes.txt')

        expect(response.status).toBe(415)
        expect(response.body).toEqual({
            success: false,
            data: null,
            errors: { message: 'Only PDFs, please.' },
        })
    })

    it('rejects files over the limit with 413, using the label', async () => {
        const response = await request(app)
            .post('/upload')
            .attach('file', Buffer.alloc(MAX + 1, 1), 'big.pdf')

        expect(response.status).toBe(413)
        expect(response.body.success).toBe(false)
        expect(response.body.errors.message).toMatch(/^File is too large/)
    })

    it('rejects more than one file with 400', async () => {
        const response = await request(app)
            .post('/upload')
            .attach('file', Buffer.from('%PDF-'), 'a.pdf')
            .attach('file', Buffer.from('%PDF-'), 'b.pdf')

        expect(response.status).toBe(400)
        expect(response.body.errors.message).toMatch(/single file/)
    })

    it('rejects a request without a file with 400', async () => {
        const response = await request(app)
            .post('/upload')
            .set('Content-Type', 'multipart/form-data; boundary=x')
            .send('--x--\r\n')

        expect(response.status).toBe(400)
        expect(response.body.errors.message).toMatch(/no file uploaded/i)
    })
})
