/**
 * End-to-end test of the profile picture flow over real HTTP, without Docker:
 *
 *   browser-like fetch + FormData ──▶ real Express app (passport, multer,
 *   magic-byte check, @aws-sdk/client-s3) ──▶ fake S3 server (Bun.serve, stores
 *   objects in memory and serves them publicly, like the SeaweedFS bucket)
 *
 * MongoDB is replaced by an in-memory User model so the test runs anywhere.
 */
import { it, describe, expect, beforeAll, afterAll, mock } from 'bun:test'
import { Types } from 'mongoose'

// ---- in-memory stand-in for the Mongoose User model -------------------------
type UserDoc = Record<string, unknown> & { _id: Types.ObjectId }
const users = new Map<string, UserDoc>()
const withSelect = <T>(value: T) => {
    const promise = Promise.resolve(value) as Promise<T> & {
        select: () => Promise<T>
    }
    promise.select = () => Promise.resolve(value)
    return promise
}
const strip = (doc: UserDoc | undefined) => {
    if (!doc) return null
    const { password: _password, ...rest } = doc
    return { ...rest, toJSON: () => rest }
}
mock.module('@/models/user', () => ({
    default: {
        findOne: ({ _id }: { _id: string }) =>
            withSelect(strip(users.get(String(_id)))),
        findById: (id: string) => withSelect(strip(users.get(String(id)))),
        findByIdAndUpdate: (
            id: string,
            update: { $set: Record<string, unknown> }
        ) => {
            const doc = users.get(String(id))
            if (doc) Object.assign(doc, update.$set)
            return withSelect(strip(doc))
        },
    },
}))

// ---- fake S3 (public-read bucket) -------------------------------------------
const objects = new Map<string, { body: Uint8Array; type: string }>()
const s3 = Bun.serve({
    port: 0,
    async fetch(req) {
        const key = decodeURIComponent(new URL(req.url).pathname.slice(1))
        if (req.method === 'PUT') {
            objects.set(key, {
                body: new Uint8Array(await req.arrayBuffer()),
                type: req.headers.get('content-type') ?? '',
            })
            return new Response(null, { status: 200, headers: { ETag: '"1"' } })
        }
        if (req.method === 'DELETE') {
            objects.delete(key)
            return new Response(null, { status: 204 })
        }
        if (req.method === 'GET' || req.method === 'HEAD') {
            const object = objects.get(key)
            if (!object) return new Response('NoSuchKey', { status: 404 })
            return new Response(object.body, {
                headers: { 'content-type': object.type },
            })
        }
        return new Response(null, { status: 405 })
    },
})
process.env.S3_ENDPOINT = `http://localhost:${s3.port}`
process.env.S3_PUBLIC_URL = `http://localhost:${s3.port}`

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const json = (response: Response) => response.json() as Promise<any>

const png = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6,
])

let api: ReturnType<typeof Bun.serve> | { stop: () => void }
let baseUrl = ''
let cookie = ''
const userId = new Types.ObjectId()

describe('profile picture upload – end to end over HTTP', () => {
    beforeAll(async () => {
        users.set(String(userId), {
            _id: userId,
            name: 'Jane Goose',
            email: 'jane@goose.app',
            password: 'hashed',
        })
        const { app } = await import('@/index')
        const { generateJwtToken } = await import('@/lib/jsonWebToken')
        cookie = `access_token=${generateJwtToken({
            _id: userId,
            name: 'Jane Goose',
            email: 'jane@goose.app',
        })}`

        const server = app.listen(0)
        await new Promise((resolve) => server.once('listening', resolve))
        const address = server.address()
        baseUrl = `http://localhost:${
            typeof address === 'object' && address ? address.port : 0
        }`
        api = { stop: () => server.close() }
    })

    afterAll(() => {
        api.stop()
        s3.stop(true)
    })

    it('GET /api/v1/health identifies a build that has the upload feature', async () => {
        const response = await fetch(`${baseUrl}/api/v1/health`)
        expect(response.status).toBe(200)
        const body = await json(response)
        expect(body.features.avatarUpload).toBe(true)
    })

    it('PUT /api/v1/user/avatar without a session is 401, not 404', async () => {
        const response = await fetch(`${baseUrl}/api/v1/user/avatar`, {
            method: 'PUT',
        })
        expect(response.status).toBe(401)
    })

    it('uploads like the browser does and the image is publicly served from the bucket', async () => {
        const form = new FormData()
        form.append(
            'avatar',
            new File([png], 'me.png', { type: 'image/png' }),
            'me.png'
        )

        const response = await fetch(`${baseUrl}/api/v1/user/avatar`, {
            method: 'PUT',
            headers: { cookie },
            body: form,
        })
        expect(response.status).toBe(200)
        const { data, errors } = await json(response)
        expect(errors).toBeNull()
        expect(data.avatarKey).toMatch(
            new RegExp(`^avatars/${userId}/[0-9a-f-]{36}\\.png$`)
        )
        expect(data.avatarURL).toBe(
            `http://localhost:${s3.port}/goose-track-uploads/${data.avatarKey}`
        )
        expect(data.password).toBeUndefined()

        // the URL the <img> tag will use actually serves the bytes we uploaded
        const image = await fetch(data.avatarURL)
        expect(image.status).toBe(200)
        expect(image.headers.get('content-type')).toBe('image/png')
        expect(new Uint8Array(await image.arrayBuffer())).toEqual(png)

        // and /user/me (what the client loads on refresh) now carries it
        const me = await fetch(`${baseUrl}/api/v1/user/me`, {
            headers: { cookie },
        })
        expect((await json(me)).user.avatarURL).toBe(data.avatarURL)
    })

    it('replacing the picture removes the previous object from the bucket', async () => {
        const before = [...objects.keys()]
        expect(before).toHaveLength(1)

        const form = new FormData()
        form.append(
            'avatar',
            new File([png], 'again.png', { type: 'image/png' })
        )
        const response = await fetch(`${baseUrl}/api/v1/user/avatar`, {
            method: 'PUT',
            headers: { cookie },
            body: form,
        })
        expect(response.status).toBe(200)

        await new Promise((resolve) => setTimeout(resolve, 50)) // delete is fire-and-forget
        expect(objects.has(before[0])).toBe(false)
        expect(objects.size).toBe(1)
    })

    it('rejects a non-image disguised as PNG (415) and an oversized image (413)', async () => {
        const fake = new FormData()
        fake.append(
            'avatar',
            new File(['<html>nope</html>'], 'x.png', { type: 'image/png' })
        )
        const fakeResponse = await fetch(`${baseUrl}/api/v1/user/avatar`, {
            method: 'PUT',
            headers: { cookie },
            body: fake,
        })
        expect(fakeResponse.status).toBe(415)

        const { default: config } = await import('@/configs/config')
        const big = new Uint8Array(config.uploads.maxImageSizeBytes + 1)
        big.set(png)
        const bigForm = new FormData()
        bigForm.append(
            'avatar',
            new File([big], 'big.png', { type: 'image/png' })
        )
        const bigResponse = await fetch(`${baseUrl}/api/v1/user/avatar`, {
            method: 'PUT',
            headers: { cookie },
            body: bigForm,
        })
        expect(bigResponse.status).toBe(413)
        expect((await json(bigResponse)).errors.message).toMatch(/too large/i)

        expect(objects.size).toBe(1) // nothing extra was stored
    })
})
