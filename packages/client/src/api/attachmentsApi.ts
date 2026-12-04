import { isAxiosError } from 'axios'
import ApiService, { type Response } from '.'

/** A file attached to a task, as returned by the API (never includes the storage key). */
export type TaskAttachment = {
    _id: string
    name: string
    size: number
    mimeType: string
    uploadedAt: string
}

export type AttachmentError = { message: string }
export type AttachmentResponse<D> = Response<D, AttachmentError>

const apiV1 = () => ApiService.getApiInstance('v1')

const DEFAULT_MESSAGES: Record<number, string> = {
    400: 'This file was rejected by the server.',
    401: 'Your session has expired. Please log in again.',
    404: 'This task or file no longer exists.',
    409: 'This task already has the maximum number of attachments.',
    413: 'This file is too large.',
    415: 'This file type is not supported.',
    502: 'The file storage is unavailable. Please try again in a moment.',
}

/** Error bodies are JSON, but a blob request gets them as a Blob. */
const readErrorMessage = async (data: unknown): Promise<string | undefined> => {
    if (data instanceof Blob) {
        try {
            return JSON.parse(await data.text())?.errors?.message
        } catch {
            return undefined
        }
    }
    return (data as { errors?: AttachmentError } | undefined)?.errors?.message
}

const toFailure = async (error: unknown): Promise<AttachmentError> => {
    if (isAxiosError(error)) {
        if (error.code === 'ERR_CANCELED') {
            return { message: 'Upload cancelled.' }
        }
        if (!error.response) {
            return {
                message: 'Network error. Please check your connection.',
            }
        }
        const message = await readErrorMessage(error.response.data)
        return {
            message:
                message ??
                DEFAULT_MESSAGES[error.response.status] ??
                'Something went wrong. Please try again.',
        }
    }
    return { message: 'Something went wrong. Please try again.' }
}

export type UploadAttachmentOptions = {
    /** Called with 0..100 while the file is being sent. */
    onProgress?: (percent: number) => void
    signal?: AbortSignal
}

/**
 * POST /tasks/:taskId/attachments (multipart/form-data, field `file`).
 * The server verifies type, size and the per-task limit again.
 */
export const uploadTaskAttachment = async (
    taskId: string,
    file: File,
    { onProgress, signal }: UploadAttachmentOptions = {}
): Promise<AttachmentResponse<TaskAttachment>> => {
    const formData = new FormData()
    formData.append('file', file, file.name)

    try {
        const result = await apiV1().post<{ data: TaskAttachment }>(
            `/tasks/${taskId}/attachments`,
            formData,
            {
                // Let the browser set the multipart boundary.
                headers: { 'Content-Type': 'multipart/form-data' },
                signal,
                onUploadProgress: (event) => {
                    if (!onProgress) return
                    const total = event.total ?? file.size
                    if (!total) return
                    onProgress(
                        Math.min(100, Math.round((event.loaded / total) * 100))
                    )
                },
            }
        )
        return { success: true, data: result.data.data, errors: null }
    } catch (error) {
        return { success: false, data: null, errors: await toFailure(error) }
    }
}

export const deleteTaskAttachment = async (
    taskId: string,
    attachmentId: string
): Promise<AttachmentResponse<TaskAttachment>> => {
    try {
        const result = await apiV1().delete<{ data: TaskAttachment }>(
            `/tasks/${taskId}/attachments/${attachmentId}`
        )
        return { success: true, data: result.data.data, errors: null }
    } catch (error) {
        return { success: false, data: null, errors: await toFailure(error) }
    }
}

/**
 * Downloads an attachment as a Blob.
 *
 * The file can't be linked to directly: the bucket is private, so it is served
 * by the API (auth cookie required) as `Content-Disposition: attachment`. For
 * previewing we therefore fetch the bytes and turn them into an object URL.
 */
export const fetchTaskAttachmentBlob = async (
    taskId: string,
    attachmentId: string,
    { signal }: { signal?: AbortSignal } = {}
): Promise<AttachmentResponse<Blob>> => {
    try {
        const result = await apiV1().get<Blob>(
            `/tasks/${taskId}/attachments/${attachmentId}`,
            { responseType: 'blob', signal }
        )
        return { success: true, data: result.data, errors: null }
    } catch (error) {
        return { success: false, data: null, errors: await toFailure(error) }
    }
}
