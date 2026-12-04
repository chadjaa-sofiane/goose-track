import {
    S3Client,
    PutObjectCommand,
    DeleteObjectCommand,
    GetObjectCommand,
    HeadBucketCommand,
} from '@aws-sdk/client-s3'
import type { Readable } from 'node:stream'
import chalk from 'chalk'
import config from '@/configs/config'

/**
 * Thin wrapper around the S3 client so the rest of the API never deals with
 * AWS SDK details. Works against SeaweedFS locally (docker compose) and any
 * S3-compatible provider in production – only the S3_* env vars change.
 */

let client: S3Client | null = null

export const getStorageClient = () => {
    if (!client) {
        const { endpoint, region, forcePathStyle, accessKey, secretKey } =
            config.storage
        client = new S3Client({
            endpoint,
            region,
            forcePathStyle,
            credentials: {
                accessKeyId: accessKey,
                secretAccessKey: secretKey,
            },
        })
    }
    return client
}

/** Test helper: swap the underlying client (e.g. for a mock). */
export const setStorageClient = (next: S3Client | null) => {
    client = next
}

/** Public, browser-reachable URL of an object in the uploads bucket. */
export const getPublicUrl = (key: string) => {
    const { publicUrl, bucket } = config.storage
    return `${publicUrl}/${bucket}/${key
        .split('/')
        .map(encodeURIComponent)
        .join('/')}`
}

/**
 * Low-level PUT into any bucket. Prefer `uploadObject` for public uploads;
 * use this directly for private buckets (no public URL to hand out).
 */
export const putObject = async ({
    bucket,
    key,
    body,
    contentType,
    cacheControl,
}: {
    bucket: string
    key: string
    body: Buffer
    contentType: string
    cacheControl?: string
}) => {
    await getStorageClient().send(
        new PutObjectCommand({
            Bucket: bucket,
            Key: key,
            Body: body,
            ContentType: contentType,
            ...(cacheControl ? { CacheControl: cacheControl } : {}),
        })
    )
}

/** Uploads into the public uploads bucket and returns the public URL. */
export const uploadObject = async (
    key: string,
    body: Buffer,
    contentType: string
) => {
    await putObject({
        bucket: config.storage.bucket,
        key,
        body,
        contentType,
        // 1 year, immutable – keys are unique per upload so caching is safe.
        cacheControl: 'public, max-age=31536000, immutable',
    })
    return { key, url: getPublicUrl(key) }
}

export const deleteObject = async (
    key: string,
    bucket: string = config.storage.bucket
) => {
    await getStorageClient().send(
        new DeleteObjectCommand({
            Bucket: bucket,
            Key: key,
        })
    )
}

/**
 * Deletes several objects, one request per key, and never throws: returns the
 * keys that could not be deleted so the caller can log them.
 *
 * One-by-one on purpose: the batch `DeleteObjects` call relies on request
 * checksum headers that not every S3-compatible server handles the same way,
 * and callers only ever delete a handful of keys (max attachments per task).
 */
export const deleteObjects = async (keys: string[], bucket: string) => {
    const results = await Promise.allSettled(
        keys.map((key) => deleteObject(key, bucket))
    )
    return keys.filter((_, index) => results[index].status === 'rejected')
}

/** Thrown by `getObjectStream` when the key does not exist in the bucket. */
export class ObjectNotFoundError extends Error {
    constructor(key: string) {
        super(`object "${key}" not found`)
        this.name = 'ObjectNotFoundError'
    }
}

const isNotFound = (error: unknown) => {
    const { name, $metadata } = (error ?? {}) as {
        name?: string
        $metadata?: { httpStatusCode?: number }
    }
    return (
        name === 'NoSuchKey' ||
        name === 'NotFound' ||
        $metadata?.httpStatusCode === 404
    )
}

/**
 * Opens an object for streaming (e.g. piping a private file to the client).
 * Throws `ObjectNotFoundError` when the key is missing, anything else as-is.
 */
export const getObjectStream = async (key: string, bucket: string) => {
    try {
        const response = await getStorageClient().send(
            new GetObjectCommand({ Bucket: bucket, Key: key })
        )
        if (!response.Body) throw new ObjectNotFoundError(key)
        return {
            // In Node/Bun the SDK hands back a Node.js Readable.
            body: response.Body as Readable,
            contentLength: response.ContentLength,
            contentType: response.ContentType,
        }
    } catch (error) {
        if (isNotFound(error)) throw new ObjectNotFoundError(key)
        throw error
    }
}

/**
 * Non-fatal startup probe: logs whether the uploads bucket is reachable with
 * the configured credentials so a misconfigured S3_* / missing bucket shows up
 * in the API logs immediately instead of at the first upload.
 */
export const checkStorage = async () => {
    const { endpoint, bucket, attachmentsBucket } = config.storage
    const probes: { bucket: string; usedFor: string }[] = [
        { bucket, usedFor: 'profile picture uploads' },
        { bucket: attachmentsBucket, usedFor: 'task attachments' },
    ]
    let allReady = true
    for (const probe of probes) {
        try {
            await getStorageClient().send(
                new HeadBucketCommand({ Bucket: probe.bucket })
            )
            console.log(
                chalk.greenBright(
                    `object storage ready: bucket "${probe.bucket}" at ${endpoint}`
                )
            )
        } catch (error) {
            allReady = false
            const reason =
                error instanceof Error
                    ? `${error.name}: ${error.message}`
                    : error
            console.warn(
                chalk.yellow(
                    `object storage NOT reachable (bucket "${probe.bucket}" at ${endpoint}): ${reason}\n` +
                        `  ${probe.usedFor} will fail until this is fixed. ` +
                        `Check the S3_* variables and, in Docker, "docker compose logs s3-init".`
                )
            )
        }
    }
    return allReady
}
