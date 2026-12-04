import request from 'supertest'
import {
    it,
    describe,
    expect,
    beforeAll,
    afterEach,
    afterAll,
    beforeEach,
} from 'bun:test'
import type { S3Client } from '@aws-sdk/client-s3'
import { PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3'
import { app, mongooseConnection } from '@/index'
import User from '@/models/user'
import { password } from 'bun'
import { generateJwtToken } from '@/lib/jsonWebToken'
import { setStorageClient } from '@/lib/storage'
import config from '@/configs/config'

// Fake S3 client: records every command instead of talking to the bucket.
const sent: { name: string; input: Record<string, unknown> }[] = []
const fakeClient = {
    send: async (command: PutObjectCommand | DeleteObjectCommand) => {
        sent.push({
            name: command.constructor.name,
            input: { ...command.input },
        })
        return {}
    },
} as unknown as S3Client

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0])
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])

const createUser = async (overrides: Record<string, unknown> = {}) => {
    const hashPassword = await password.hash('password123AB!', {
        algorithm: 'argon2d',
    })
    const savedUser = await new User({
        name: 'John Doe',
        email: 'johndoe@email.com',
        password: hashPassword,
        ...overrides,
    }).save()
    const jwtToken = generateJwtToken({
        _id: savedUser._id,
        name: savedUser.name,
        email: savedUser.email,
    })
    return { savedUser, cookie: `access_token=${jwtToken}` }
}

describe('updateUserAvatar', () => {
    const path = '/api/v1/user/avatar'

    beforeAll(async () => {
        await mongooseConnection.connect()
    })

    beforeEach(() => {
        sent.length = 0
        setStorageClient(fakeClient)
    })

    afterEach(async () => {
        setStorageClient(null)
        await User.deleteMany({})
    })

    afterAll(async () => {
        await mongooseConnection.disconnect()
    })

    it('uploads the image, stores key + public URL on the user', async () => {
        const { savedUser, cookie } = await createUser()

        const response = await request(app)
            .put(path)
            .set('Cookie', cookie)
            .attach('avatar', png, {
                filename: 'me.png',
                contentType: 'image/png',
            })

        expect(response.status).toBe(200)
        expect(response.body.errors).toBeNull()
        expect(response.body.data.password).toBeUndefined()

        const keyPattern = new RegExp(
            `^avatars/${savedUser._id}/[0-9a-f-]{36}\\.png$`
        )
        expect(response.body.data.avatarKey).toMatch(keyPattern)
        expect(response.body.data.avatarURL).toBe(
            `${config.storage.publicUrl}/${config.storage.bucket}/${response.body.data.avatarKey}`
        )

        const updated = await User.findById(savedUser._id)
        expect(updated?.avatarKey).toBe(response.body.data.avatarKey)
        expect(updated?.avatarURL).toBe(response.body.data.avatarURL)

        expect(sent).toHaveLength(1)
        expect(sent[0].name).toBe('PutObjectCommand')
        expect(sent[0].input).toMatchObject({
            Bucket: config.storage.bucket,
            Key: response.body.data.avatarKey,
            ContentType: 'image/png',
        })
    })

    it('replaces an existing avatar and deletes the old object', async () => {
        const { cookie } = await createUser({
            avatarKey: 'avatars/old/old.png',
            avatarURL: 'http://old/avatars/old/old.png',
        })

        const response = await request(app)
            .put(path)
            .set('Cookie', cookie)
            .attach('avatar', jpeg, {
                filename: 'me.jpg',
                contentType: 'image/jpeg',
            })

        expect(response.status).toBe(200)
        expect(response.body.data.avatarKey).toMatch(/\.jpg$/)

        // deletion is fire-and-forget; give it a tick
        await new Promise((resolve) => setTimeout(resolve, 10))
        const names = sent.map((command) => command.name)
        expect(names).toContain('PutObjectCommand')
        expect(names).toContain('DeleteObjectCommand')
        const deletion = sent.find((c) => c.name === 'DeleteObjectCommand')
        expect(deletion?.input).toEqual({
            Bucket: config.storage.bucket,
            Key: 'avatars/old/old.png',
        })
    })

    it('uses the sniffed content type, not the declared one', async () => {
        const { cookie } = await createUser()

        // Declared as PNG, actually a JPEG.
        const response = await request(app)
            .put(path)
            .set('Cookie', cookie)
            .attach('avatar', jpeg, {
                filename: 'fake.png',
                contentType: 'image/png',
            })

        expect(response.status).toBe(200)
        expect(response.body.data.avatarKey).toMatch(/\.jpg$/)
        expect(sent[0].input.ContentType).toBe('image/jpeg')
    })

    it('rejects files whose content is not an image even with an image mime type', async () => {
        const { savedUser, cookie } = await createUser()

        const response = await request(app)
            .put(path)
            .set('Cookie', cookie)
            .attach('avatar', Buffer.from('<html>not an image</html>'), {
                filename: 'evil.png',
                contentType: 'image/png',
            })

        expect(response.status).toBe(415)
        expect(response.body.data).toBeNull()
        expect(sent).toHaveLength(0)
        const user = await User.findById(savedUser._id)
        expect(user?.avatarKey).toBeUndefined()
    })

    it('rejects non-image mime types with 415', async () => {
        const { cookie } = await createUser()

        const response = await request(app)
            .put(path)
            .set('Cookie', cookie)
            .attach('avatar', Buffer.from('hello'), {
                filename: 'notes.txt',
                contentType: 'text/plain',
            })

        expect(response.status).toBe(415)
        expect(sent).toHaveLength(0)
    })

    it('rejects files above the size limit with 413', async () => {
        const { cookie } = await createUser()
        const tooBig = Buffer.concat([
            png,
            Buffer.alloc(config.uploads.maxImageSizeBytes, 1),
        ])

        const response = await request(app)
            .put(path)
            .set('Cookie', cookie)
            .attach('avatar', tooBig, {
                filename: 'huge.png',
                contentType: 'image/png',
            })

        expect(response.status).toBe(413)
        expect(response.body.errors.message).toMatch(/too large/i)
        expect(sent).toHaveLength(0)
    })

    it('rejects requests without a file with 400', async () => {
        const { cookie } = await createUser()

        const response = await request(app)
            .put(path)
            .set('Cookie', cookie)
            .field('name', 'nope')

        expect(response.status).toBe(400)
        expect(sent).toHaveLength(0)
    })

    it('requires authentication', async () => {
        const response = await request(app).put(path).attach('avatar', png, {
            filename: 'me.png',
            contentType: 'image/png',
        })

        expect(response.status).toBe(401)
        expect(sent).toHaveLength(0)
    })

    it('returns 502 and leaves the user untouched when storage fails', async () => {
        const { savedUser, cookie } = await createUser()
        setStorageClient({
            send: async () => {
                throw new Error('bucket unreachable')
            },
        } as unknown as S3Client)

        const response = await request(app)
            .put(path)
            .set('Cookie', cookie)
            .attach('avatar', png, {
                filename: 'me.png',
                contentType: 'image/png',
            })

        expect(response.status).toBe(502)
        const user = await User.findById(savedUser._id)
        expect(user?.avatarKey).toBeUndefined()
    })
})
