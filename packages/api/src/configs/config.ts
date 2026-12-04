interface Config {
    env: string
    port: number | string
    hostname: string
    publicJwtKey: string
    privateJwtKey: string
    database: {
        url: string
        db_name: string
    }
    storage: StorageConfig
    uploads: UploadsConfig
}

/** S3-compatible object storage (SeaweedFS locally, any S3 provider in prod). */
export interface StorageConfig {
    endpoint: string
    region: string
    forcePathStyle: boolean
    accessKey: string
    secretKey: string
    /** Public-read bucket (profile pictures), served straight to the browser. */
    bucket: string
    /** Base URL the browser uses to load objects: `${publicUrl}/${bucket}/${key}` */
    publicUrl: string
    /**
     * Private bucket for task attachments. Never publicly readable: files are
     * only downloaded through the API, which checks task ownership first.
     */
    attachmentsBucket: string
}

export interface UploadsConfig {
    /** Max accepted size for profile images, in bytes. */
    maxImageSizeBytes: number
    /** Max accepted size for a single task attachment, in bytes. */
    maxAttachmentSizeBytes: number
    /** Max number of attachments a single task can have. */
    maxAttachmentsPerTask: number
}

const parseBoolean = (value: string | undefined, fallback: boolean) => {
    if (value === undefined || value === '') return fallback
    return ['1', 'true', 'yes', 'on'].includes(value.trim().toLowerCase())
}

const parsePositiveNumber = (value: string | undefined, fallback: number) => {
    const parsed = Number(value)
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

const storage: StorageConfig = {
    endpoint: process.env.S3_ENDPOINT || 'http://localhost:8333',
    region: process.env.S3_REGION || 'us-east-1',
    forcePathStyle: parseBoolean(process.env.S3_FORCE_PATH_STYLE, true),
    accessKey: process.env.S3_ACCESS_KEY || 'goosetrack',
    secretKey: process.env.S3_SECRET_KEY || 'goosetrack-secret',
    bucket: process.env.S3_BUCKET || 'goose-track-uploads',
    publicUrl: (process.env.S3_PUBLIC_URL || 'http://localhost:8333').replace(
        /\/+$/,
        ''
    ),
    attachmentsBucket:
        process.env.S3_ATTACHMENTS_BUCKET || 'goose-track-attachments',
}

const uploads: UploadsConfig = {
    maxImageSizeBytes:
        parsePositiveNumber(process.env.UPLOAD_MAX_IMAGE_SIZE_MB, 5) *
        1024 *
        1024,
    maxAttachmentSizeBytes:
        parsePositiveNumber(process.env.UPLOAD_MAX_ATTACHMENT_SIZE_MB, 25) *
        1024 *
        1024,
    maxAttachmentsPerTask: 10,
}

const privateJwtKey = await Bun.file('private-key.pem').text()
const publicJwtKey = await Bun.file('public-key.pem').text()

const commonConfigs = {
    port: process.env.PORT || 3000,
    privateJwtKey,
    publicJwtKey,
    storage,
    uploads,
}

const developmentConfigs = {
    ...commonConfigs,
    env: 'development',
    hostname: 'localhost',
    database: {
        url:
            process.env.MONGODB_DEVELOPMENT_URI ||
            process.env.MONGODB_DEVELOPEMENT_URI ||
            'mongodb://localhost:27017/development',
        db_name: 'development',
    },
}

const productionConfigs = {
    ...commonConfigs,
    env: 'production',
    hostname: process.env.HOSTNAME || '',
    database: {
        url: process.env.MONGODB_PRODUCTION_URI || '',
        db_name: 'production',
    },
}

const testConfigs = {
    ...commonConfigs,
    env: 'test',
    hostname: process.env.HOSTNAME || '',
    database: {
        url: process.env.MONGODB_TEST_URI || 'mongodb://localhost:27017/test',
        db_name: 'test',
    },
}

const APP_ENV =
    (process.env.NODE_ENV as 'development' | 'production' | 'test') ||
    'development'

const configs: Record<'development' | 'production' | 'test', Config> = {
    development: developmentConfigs,
    production: productionConfigs,
    test: testConfigs,
}

export default configs[APP_ENV] || developmentConfigs
