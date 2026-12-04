import { it, describe, expect, afterEach } from 'bun:test'
import type { S3Client } from '@aws-sdk/client-s3'
import {
    PutObjectCommand,
    DeleteObjectCommand,
    GetObjectCommand,
} from '@aws-sdk/client-s3'
import { Readable } from 'node:stream'
import config from '@/configs/config'
import {
    deleteObject,
    deleteObjects,
    getObjectStream,
    getPublicUrl,
    ObjectNotFoundError,
    putObject,
    setStorageClient,
    uploadObject,
} from '../storage'

const createFakeClient = () => {
    const sent: unknown[] = []
    const client = {
        send: async (command: unknown) => {
            sent.push(command)
            return {}
        },
    } as unknown as S3Client
    return { client, sent }
}

describe('storage', () => {
    afterEach(() => setStorageClient(null))

    it('builds public URLs from S3_PUBLIC_URL + bucket + encoded key', () => {
        expect(getPublicUrl('avatars/abc/1.png')).toBe(
            `${config.storage.publicUrl}/${config.storage.bucket}/avatars/abc/1.png`
        )
        expect(getPublicUrl('a b/ü.png')).toBe(
            `${config.storage.publicUrl}/${config.storage.bucket}/a%20b/%C3%BC.png`
        )
    })

    it('uploads with the configured bucket, key and content type', async () => {
        const { client, sent } = createFakeClient()
        setStorageClient(client)

        const body = Buffer.from('img')
        const result = await uploadObject('avatars/u/1.png', body, 'image/png')

        expect(sent).toHaveLength(1)
        const command = sent[0] as PutObjectCommand
        expect(command).toBeInstanceOf(PutObjectCommand)
        expect(command.input).toMatchObject({
            Bucket: config.storage.bucket,
            Key: 'avatars/u/1.png',
            Body: body,
            ContentType: 'image/png',
        })
        expect(result).toEqual({
            key: 'avatars/u/1.png',
            url: getPublicUrl('avatars/u/1.png'),
        })
    })

    it('deletes by key from the configured bucket', async () => {
        const { client, sent } = createFakeClient()
        setStorageClient(client)

        await deleteObject('avatars/u/old.png')

        const command = sent[0] as DeleteObjectCommand
        expect(command).toBeInstanceOf(DeleteObjectCommand)
        expect(command.input).toEqual({
            Bucket: config.storage.bucket,
            Key: 'avatars/u/old.png',
        })
    })

    it('putObject writes to the given bucket and only sets CacheControl when asked', async () => {
        const { client, sent } = createFakeClient()
        setStorageClient(client)

        await putObject({
            bucket: 'private-bucket',
            key: 'attachments/u/t/1.pdf',
            body: Buffer.from('%PDF-'),
            contentType: 'application/pdf',
        })

        const command = sent[0] as PutObjectCommand
        expect(command).toBeInstanceOf(PutObjectCommand)
        expect(command.input.Bucket).toBe('private-bucket')
        expect(command.input.ContentType).toBe('application/pdf')
        expect(command.input).not.toHaveProperty('CacheControl')
    })

    it('deleteObject can target another bucket', async () => {
        const { client, sent } = createFakeClient()
        setStorageClient(client)

        await deleteObject('attachments/u/t/1.pdf', 'private-bucket')

        expect((sent[0] as DeleteObjectCommand).input).toEqual({
            Bucket: 'private-bucket',
            Key: 'attachments/u/t/1.pdf',
        })
    })

    it('deleteObjects deletes every key and reports the ones that failed', async () => {
        const deleted: string[] = []
        setStorageClient({
            send: async (command: DeleteObjectCommand) => {
                if (command.input.Key === 'b') throw new Error('boom')
                deleted.push(command.input.Key as string)
                return {}
            },
        } as unknown as S3Client)

        const failed = await deleteObjects(['a', 'b', 'c'], 'private-bucket')

        expect(deleted.sort()).toEqual(['a', 'c'])
        expect(failed).toEqual(['b'])
    })

    it('getObjectStream returns the body stream and metadata', async () => {
        const body = Readable.from([Buffer.from('hello')])
        const { client, sent } = createFakeClient()
        client.send = (async (command: unknown) => {
            sent.push(command)
            return { Body: body, ContentLength: 5, ContentType: 'text/plain' }
        }) as S3Client['send']
        setStorageClient(client)

        const result = await getObjectStream('k', 'private-bucket')

        const command = sent[0] as GetObjectCommand
        expect(command).toBeInstanceOf(GetObjectCommand)
        expect(command.input).toEqual({ Bucket: 'private-bucket', Key: 'k' })
        expect(result.body).toBe(body)
        expect(result.contentLength).toBe(5)
        expect(result.contentType).toBe('text/plain')
    })

    it('getObjectStream maps a missing key to ObjectNotFoundError', async () => {
        setStorageClient({
            send: async () => {
                throw Object.assign(
                    new Error('The specified key does not exist.'),
                    {
                        name: 'NoSuchKey',
                        $metadata: { httpStatusCode: 404 },
                    }
                )
            },
        } as unknown as S3Client)

        await expect(
            getObjectStream('gone', 'private-bucket')
        ).rejects.toBeInstanceOf(ObjectNotFoundError)
    })

    it('getObjectStream rethrows other storage errors unchanged', async () => {
        const failure = new Error('connection refused')
        setStorageClient({
            send: async () => {
                throw failure
            },
        } as unknown as S3Client)

        await expect(getObjectStream('k', 'private-bucket')).rejects.toBe(
            failure
        )
    })
})
