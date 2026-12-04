import { it, describe, expect, afterEach } from 'bun:test'
import type { S3Client } from '@aws-sdk/client-s3'
import { PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3'
import config from '@/configs/config'
import {
    deleteObject,
    getPublicUrl,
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
})
