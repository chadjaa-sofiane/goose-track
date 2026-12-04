import request from 'supertest'
import {
    it,
    describe,
    expect,
    beforeAll,
    beforeEach,
    afterEach,
    afterAll,
} from 'bun:test'
import type { S3Client } from '@aws-sdk/client-s3'
import { Readable } from 'node:stream'
import { Types } from 'mongoose'
import { app, mongooseConnection } from '@/index'
import config from '@/configs/config'
import Task from '@/models/task'
import { setStorageClient } from '@/lib/storage'
import {
    TASKS_PATH,
    cleanupTasksAndUsers,
    createTaskFor,
    createUserWithToken,
} from './helpers'

// ---- in-memory S3 -----------------------------------------------------------
type StoredObject = { body: Buffer; contentType?: string }
const buckets = new Map<string, Map<string, StoredObject>>()
const calls: { name: string; bucket: string; key?: string }[] = []
/** Per-test hooks to simulate failures / races. */
let beforePut: (() => Promise<void> | void) | null = null
let failDeletes = false

const bucket = (name: string) => {
    if (!buckets.has(name)) buckets.set(name, new Map())
    return buckets.get(name)!
}

const fakeS3 = {
    send: async (command: {
        constructor: { name: string }
        input: Record<string, unknown>
    }) => {
        const name = command.constructor.name
        const { Bucket, Key } = command.input as { Bucket: string; Key: string }
        calls.push({ name, bucket: Bucket, key: Key })
        switch (name) {
            case 'PutObjectCommand':
                await beforePut?.()
                bucket(Bucket).set(Key, {
                    body: command.input.Body as Buffer,
                    contentType: command.input.ContentType as string,
                })
                return {}
            case 'GetObjectCommand': {
                const object = bucket(Bucket).get(Key)
                if (!object) {
                    throw Object.assign(new Error('NoSuchKey'), {
                        name: 'NoSuchKey',
                        $metadata: { httpStatusCode: 404 },
                    })
                }
                return {
                    Body: Readable.from([object.body]),
                    ContentLength: object.body.length,
                    ContentType: object.contentType,
                }
            }
            case 'DeleteObjectCommand':
                if (failDeletes) throw new Error('storage down')
                bucket(Bucket).delete(Key)
                return {}
            default:
                return {}
        }
    },
} as unknown as S3Client

const ATTACHMENTS = config.storage.attachmentsBucket
const storedKeys = () => [...bucket(ATTACHMENTS).keys()]
const putCalls = () => calls.filter((c) => c.name === 'PutObjectCommand')

// ---- fixtures -----------------------------------------------------------------
const pdf = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF')
const png = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48,
])

const attachmentsPath = (taskId: string) =>
    `${TASKS_PATH}/${taskId}/attachments`
const attachmentPath = (taskId: string, attachmentId: string) =>
    `${attachmentsPath(taskId)}/${attachmentId}`

const setup = async (email = 'johndoe@email.com') => {
    const { user, cookie } = await createUserWithToken(email)
    const task = await createTaskFor(user._id)
    return { user, cookie, task, taskId: task._id.toString() }
}

const upload = (
    taskId: string,
    cookie: string,
    body: Buffer = pdf,
    filename = 'spec.pdf',
    contentType = 'application/pdf'
) =>
    request(app)
        .post(attachmentsPath(taskId))
        .set('Cookie', cookie)
        .attach('file', body, { filename, contentType })

/** Fills a task with `count` attachment records straight in the DB. */
const fillTask = (taskId: Types.ObjectId | string, count: number) =>
    Task.updateOne(
        { _id: taskId },
        {
            $push: {
                attachments: {
                    $each: Array.from({ length: count }, (_, i) => ({
                        key: `attachments/x/y/filler-${i}.pdf`,
                        name: `filler-${i}.pdf`,
                        size: 1,
                        mimeType: 'application/pdf',
                    })),
                },
            },
        }
    )

describe('task attachments', () => {
    beforeAll(async () => {
        await mongooseConnection.connect()
    })

    beforeEach(() => {
        buckets.clear()
        calls.length = 0
        beforePut = null
        failDeletes = false
        setStorageClient(fakeS3)
    })

    afterEach(async () => {
        setStorageClient(null)
        await cleanupTasksAndUsers()
    })

    afterAll(async () => {
        await mongooseConnection.disconnect()
    })

    describe('POST /tasks/:id/attachments', () => {
        it('requires authentication', async () => {
            const { taskId } = await setup()

            const response = await request(app)
                .post(attachmentsPath(taskId))
                .attach('file', pdf, 'spec.pdf')

            expect(response.status).toBe(401)
            expect(calls).toHaveLength(0)
        })

        it('stores the file in the private bucket and records it on the task', async () => {
            const { user, cookie, taskId } = await setup()

            const response = await upload(taskId, cookie)

            expect(response.status).toBe(201)
            expect(response.body.success).toBe(true)
            expect(response.body.errors).toBeNull()
            const attachment = response.body.data
            expect(attachment).toMatchObject({
                name: 'spec.pdf',
                size: pdf.length,
                mimeType: 'application/pdf',
            })
            expect(attachment._id).toMatch(/^[a-f0-9]{24}$/)
            expect(new Date(attachment.uploadedAt).getTime()).not.toBeNaN()
            // the storage key is an internal detail
            expect(attachment).not.toHaveProperty('key')

            // bytes went to the *attachments* bucket, not the public one
            expect(putCalls()).toHaveLength(1)
            expect(putCalls()[0].bucket).toBe(ATTACHMENTS)
            expect(ATTACHMENTS).not.toBe(config.storage.bucket)
            const [key] = storedKeys()
            expect(key).toMatch(
                new RegExp(
                    `^attachments/${user._id}/${taskId}/[0-9a-f-]{36}\\.pdf$`
                )
            )
            expect(bucket(ATTACHMENTS).get(key)?.contentType).toBe(
                'application/pdf'
            )
            expect(bucket(ATTACHMENTS).get(key)?.body.equals(pdf)).toBe(true)

            const saved = await Task.findById(taskId)
            expect(saved?.attachments).toHaveLength(1)
            expect(saved?.attachments[0].key).toBe(key)
            expect(saved?.attachments[0]?._id?.toString()).toBe(attachment._id)
        })

        it('lists attachments (without keys) when fetching tasks', async () => {
            const { cookie, taskId } = await setup()
            await upload(taskId, cookie)

            const response = await request(app)
                .get(TASKS_PATH)
                .query({
                    start: '2024-01-01T00:00:00.000Z',
                    end: '2024-01-31T23:59:59.999Z',
                })
                .set('Cookie', cookie)

            expect(response.status).toBe(200)
            const [task] = response.body.data
            expect(task.attachments).toHaveLength(1)
            expect(task.attachments[0].name).toBe('spec.pdf')
            expect(task.attachments[0]).not.toHaveProperty('key')
        })

        it("rejects uploads to another user's task with 404, before storing anything", async () => {
            const { taskId } = await setup('owner@email.com')
            const { cookie: otherCookie } = await createUserWithToken(
                'other@email.com'
            )

            const response = await upload(taskId, otherCookie)

            expect(response.status).toBe(404)
            expect(response.body.errors.message).toBe('task not found')
            expect(calls).toHaveLength(0)
            expect((await Task.findById(taskId))?.attachments).toHaveLength(0)
        })

        it('returns 404 for a task that does not exist and 400 for a malformed id', async () => {
            const { cookie } = await createUserWithToken('johndoe@email.com')

            const missing = await upload(
                new Types.ObjectId().toString(),
                cookie
            )
            const malformed = await upload('not-an-id', cookie)

            expect(missing.status).toBe(404)
            expect(malformed.status).toBe(400)
            expect(calls).toHaveLength(0)
        })

        it('rejects extensions that are not on the allowlist with 415', async () => {
            const { cookie, taskId } = await setup()

            for (const [filename, type] of [
                ['page.html', 'text/html'],
                ['logo.svg', 'image/svg+xml'],
                ['run.exe', 'application/octet-stream'],
                ['README', 'text/plain'],
            ]) {
                const response = await upload(
                    taskId,
                    cookie,
                    Buffer.from('hello'),
                    filename,
                    type
                )
                expect(response.status).toBe(415)
                expect(response.body.errors.message).toMatch(
                    /unsupported file type/i
                )
            }
            expect(calls).toHaveLength(0)
        })

        it('rejects content that does not match the extension with 415', async () => {
            const { cookie, taskId } = await setup()

            // PNG bytes named .pdf, HTML named .png, binary named .txt
            const cases: [Buffer, string][] = [
                [png, 'fake.pdf'],
                [Buffer.from('<script>alert(1)</script>....'), 'fake.png'],
                [png, 'fake.txt'],
            ]
            for (const [body, filename] of cases) {
                const response = await upload(taskId, cookie, body, filename)
                expect(response.status).toBe(415)
                expect(response.body.errors.message).toMatch(/does not match/i)
            }
            expect(calls).toHaveLength(0)
        })

        it('ignores the declared mime type and stores the verified one', async () => {
            const { cookie, taskId } = await setup()

            const response = await upload(
                taskId,
                cookie,
                Buffer.from('# Notes\n- first'),
                'notes.md',
                'application/octet-stream'
            )

            expect(response.status).toBe(201)
            expect(response.body.data.mimeType).toBe('text/markdown')
            expect(bucket(ATTACHMENTS).get(storedKeys()[0])?.contentType).toBe(
                'text/markdown'
            )
        })

        it('keeps a sanitised version of the original file name', async () => {
            const { cookie, taskId } = await setup()

            const response = await upload(
                taskId,
                cookie,
                pdf,
                '../../secret/résumé final.pdf'
            )

            expect(response.status).toBe(201)
            expect(response.body.data.name).toBe('résumé final.pdf')
            // user-provided text never ends up in the storage key
            expect(storedKeys()[0]).not.toContain('sum')
        })

        it('rejects empty files with 400', async () => {
            const { cookie, taskId } = await setup()

            const response = await upload(
                taskId,
                cookie,
                Buffer.alloc(0),
                'empty.txt'
            )

            expect(response.status).toBe(400)
            expect(response.body.errors.message).toMatch(/empty/i)
            expect(calls).toHaveLength(0)
        })

        it('rejects files above the size limit with 413', async () => {
            const { cookie, taskId } = await setup()
            const tooBig = Buffer.alloc(
                config.uploads.maxAttachmentSizeBytes + 1,
                0x20
            )

            const response = await upload(taskId, cookie, tooBig, 'big.txt')

            expect(response.status).toBe(413)
            expect(response.body.errors.message).toMatch(/too large.*25 MB/i)
            expect(calls).toHaveLength(0)
        })

        it('rejects a new file when the task already has the maximum (409)', async () => {
            const { cookie, task, taskId } = await setup()
            await fillTask(task._id, config.uploads.maxAttachmentsPerTask)

            const response = await upload(taskId, cookie)

            expect(response.status).toBe(409)
            expect(response.body.errors.message).toMatch(
                /at most 10 attachments/
            )
            expect(calls).toHaveLength(0)
        })

        it('enforces the limit atomically and removes the uploaded object if a concurrent upload filled the task', async () => {
            const { cookie, task, taskId } = await setup()
            await fillTask(task._id, config.uploads.maxAttachmentsPerTask - 1)
            // Between the pre-check and the save, another upload takes the last slot.
            beforePut = () => fillTask(task._id, 1).then(() => undefined)

            const response = await upload(taskId, cookie)

            expect(response.status).toBe(409)
            expect(putCalls()).toHaveLength(1)
            expect(storedKeys()).toHaveLength(0) // cleaned up again
            expect((await Task.findById(taskId))?.attachments).toHaveLength(
                config.uploads.maxAttachmentsPerTask
            )
        })

        it('removes the uploaded object when the task was deleted meanwhile (404)', async () => {
            const { cookie, task, taskId } = await setup()
            beforePut = () =>
                Task.deleteOne({ _id: task._id }).then(() => undefined)

            const response = await upload(taskId, cookie)

            expect(response.status).toBe(404)
            expect(storedKeys()).toHaveLength(0)
        })

        it('returns 502 and leaves the task untouched when storage fails', async () => {
            const { cookie, taskId } = await setup()
            beforePut = () => {
                throw new Error('bucket unreachable')
            }

            const response = await upload(taskId, cookie)

            expect(response.status).toBe(502)
            expect(response.body.success).toBe(false)
            expect((await Task.findById(taskId))?.attachments).toHaveLength(0)
        })

        it('cannot be written through PATCH /tasks/:id', async () => {
            const { cookie, taskId } = await setup()
            await upload(taskId, cookie)

            const response = await request(app)
                .patch(`${TASKS_PATH}/${taskId}`)
                .set('Cookie', cookie)
                .send({
                    title: 'renamed task',
                    attachments: [],
                })

            expect(response.status).toBe(200)
            const saved = await Task.findById(taskId)
            expect(saved?.title).toBe('renamed task')
            expect(saved?.attachments).toHaveLength(1)
        })
    })

    describe('GET /tasks/:id/attachments/:attachmentId', () => {
        it('streams the file as a download with safe headers', async () => {
            const { cookie, taskId } = await setup()
            const { body } = await upload(taskId, cookie, pdf, 'résumé.pdf')

            const response = await request(app)
                .get(attachmentPath(taskId, body.data._id))
                .set('Cookie', cookie)
                .buffer(true)
                .parse((res, callback) => {
                    const chunks: Buffer[] = []
                    res.on('data', (chunk: Buffer) => chunks.push(chunk))
                    res.on('end', () => callback(null, Buffer.concat(chunks)))
                })

            expect(response.status).toBe(200)
            expect((response.body as Buffer).equals(pdf)).toBe(true)
            expect(response.headers['content-type']).toBe('application/pdf')
            expect(response.headers['content-length']).toBe(String(pdf.length))
            expect(response.headers['content-disposition']).toBe(
                `attachment; filename="r_sum_.pdf"; filename*=UTF-8''r%C3%A9sum%C3%A9.pdf`
            )
            expect(response.headers['x-content-type-options']).toBe('nosniff')
            expect(response.headers['cache-control']).toBe('private, no-store')
            expect(response.headers['content-security-policy']).toContain(
                'sandbox'
            )
        })

        it('serves text files as UTF-8', async () => {
            const { cookie, taskId } = await setup()
            const { body } = await upload(
                taskId,
                cookie,
                Buffer.from('a,b\n1,ü'),
                'data.csv',
                'text/csv'
            )

            const response = await request(app)
                .get(attachmentPath(taskId, body.data._id))
                .set('Cookie', cookie)

            expect(response.status).toBe(200)
            expect(response.headers['content-type']).toBe(
                'text/csv; charset=utf-8'
            )
            expect(response.text).toBe('a,b\n1,ü')
        })

        it('requires authentication', async () => {
            const { cookie, taskId } = await setup()
            const { body } = await upload(taskId, cookie)

            const response = await request(app).get(
                attachmentPath(taskId, body.data._id)
            )

            expect(response.status).toBe(401)
        })

        it("does not serve another user's attachment", async () => {
            const { cookie, taskId } = await setup('owner@email.com')
            const { body } = await upload(taskId, cookie)
            const { cookie: otherCookie } = await createUserWithToken(
                'other@email.com'
            )
            calls.length = 0

            const response = await request(app)
                .get(attachmentPath(taskId, body.data._id))
                .set('Cookie', otherCookie)

            expect(response.status).toBe(404)
            expect(calls).toHaveLength(0) // never touched storage
        })

        it('returns 404 for an unknown attachment, 400 for malformed ids', async () => {
            const { cookie, taskId } = await setup()
            await upload(taskId, cookie)

            const unknown = await request(app)
                .get(attachmentPath(taskId, new Types.ObjectId().toString()))
                .set('Cookie', cookie)
            const malformed = await request(app)
                .get(attachmentPath(taskId, 'nope'))
                .set('Cookie', cookie)

            expect(unknown.status).toBe(404)
            expect(unknown.body.errors.message).toBe('attachment not found')
            expect(malformed.status).toBe(400)
        })

        it('returns 404 when the object is missing from storage', async () => {
            const { cookie, taskId } = await setup()
            const { body } = await upload(taskId, cookie)
            bucket(ATTACHMENTS).clear()

            const response = await request(app)
                .get(attachmentPath(taskId, body.data._id))
                .set('Cookie', cookie)

            expect(response.status).toBe(404)
            expect(response.body.errors.message).toMatch(/no longer available/)
        })
    })

    describe('DELETE /tasks/:id/attachments/:attachmentId', () => {
        it('removes the attachment from the task and its object from the bucket', async () => {
            const { cookie, taskId } = await setup()
            const first = await upload(taskId, cookie, pdf, 'one.pdf')
            await upload(taskId, cookie, pdf, 'two.pdf')
            expect(storedKeys()).toHaveLength(2)

            const response = await request(app)
                .delete(attachmentPath(taskId, first.body.data._id))
                .set('Cookie', cookie)

            expect(response.status).toBe(200)
            expect(response.body.success).toBe(true)
            expect(response.body.data.name).toBe('one.pdf')
            expect(response.body.data).not.toHaveProperty('key')

            const saved = await Task.findById(taskId)
            expect(saved?.attachments.map((a) => a.name)).toEqual(['two.pdf'])
            expect(storedKeys()).toEqual([saved!.attachments[0].key])

            const again = await request(app)
                .delete(attachmentPath(taskId, first.body.data._id))
                .set('Cookie', cookie)
            expect(again.status).toBe(404)
        })

        it("does not delete another user's attachment", async () => {
            const { cookie, taskId } = await setup('owner@email.com')
            const { body } = await upload(taskId, cookie)
            const { cookie: otherCookie } = await createUserWithToken(
                'other@email.com'
            )

            const response = await request(app)
                .delete(attachmentPath(taskId, body.data._id))
                .set('Cookie', otherCookie)

            expect(response.status).toBe(404)
            expect((await Task.findById(taskId))?.attachments).toHaveLength(1)
            expect(storedKeys()).toHaveLength(1)
        })

        it('still succeeds when the object cannot be deleted from storage', async () => {
            const { cookie, taskId } = await setup()
            const { body } = await upload(taskId, cookie)
            failDeletes = true

            const response = await request(app)
                .delete(attachmentPath(taskId, body.data._id))
                .set('Cookie', cookie)

            expect(response.status).toBe(200)
            expect((await Task.findById(taskId))?.attachments).toHaveLength(0)
        })
    })

    describe('DELETE /tasks/:id', () => {
        it("deletes the task's attachment objects too", async () => {
            const { cookie, taskId } = await setup()
            await upload(taskId, cookie, pdf, 'one.pdf')
            await upload(taskId, cookie, pdf, 'two.pdf')
            // an unrelated object that must survive
            bucket(ATTACHMENTS).set('attachments/other/keep.pdf', { body: pdf })

            const response = await request(app)
                .delete(`${TASKS_PATH}/${taskId}`)
                .set('Cookie', cookie)

            expect(response.status).toBe(200)
            expect(response.body.data.attachments[0]).not.toHaveProperty('key')
            expect(storedKeys()).toEqual(['attachments/other/keep.pdf'])
        })

        it('still deletes the task when the objects cannot be removed', async () => {
            const { cookie, taskId } = await setup()
            await upload(taskId, cookie)
            failDeletes = true

            const response = await request(app)
                .delete(`${TASKS_PATH}/${taskId}`)
                .set('Cookie', cookie)

            expect(response.status).toBe(200)
            expect(await Task.findById(taskId)).toBeNull()
        })
    })
})
