import {
    S3Client,
    PutObjectCommand,
    DeleteObjectCommand,
    HeadBucketCommand,
} from '@aws-sdk/client-s3'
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

export const uploadObject = async (
    key: string,
    body: Buffer,
    contentType: string
) => {
    await getStorageClient().send(
        new PutObjectCommand({
            Bucket: config.storage.bucket,
            Key: key,
            Body: body,
            ContentType: contentType,
            // 1 year, immutable – keys are unique per upload so caching is safe.
            CacheControl: 'public, max-age=31536000, immutable',
        })
    )
    return { key, url: getPublicUrl(key) }
}

export const deleteObject = async (key: string) => {
    await getStorageClient().send(
        new DeleteObjectCommand({
            Bucket: config.storage.bucket,
            Key: key,
        })
    )
}

/**
 * Non-fatal startup probe: logs whether the uploads bucket is reachable with
 * the configured credentials so a misconfigured S3_* / missing bucket shows up
 * in the API logs immediately instead of at the first upload.
 */
export const checkStorage = async () => {
    const { endpoint, bucket } = config.storage
    try {
        await getStorageClient().send(new HeadBucketCommand({ Bucket: bucket }))
        console.log(
            chalk.greenBright(
                `object storage ready: bucket "${bucket}" at ${endpoint}`
            )
        )
        return true
    } catch (error) {
        const reason =
            error instanceof Error ? `${error.name}: ${error.message}` : error
        console.warn(
            chalk.yellow(
                `object storage NOT reachable (bucket "${bucket}" at ${endpoint}): ${reason}\n` +
                    `  profile picture uploads will fail until this is fixed. ` +
                    `Check the S3_* variables and, in Docker, "docker compose logs s3-init".`
            )
        )
        return false
    }
}
