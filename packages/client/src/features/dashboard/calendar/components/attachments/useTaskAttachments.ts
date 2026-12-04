import { useCallback, useEffect, useRef, useState } from 'react'
import { useAppDispatch } from '@/hooks/reduxHooks'
import { setTaskAttachments, type TasksDate } from '@/redux/calendarSlice'
import {
    deleteTaskAttachment,
    uploadTaskAttachment,
    type TaskAttachment,
} from '@/api/attachmentsApi'
import { fitAttachments, validateAttachmentFile } from '@/lib/attachment'

export type UploadStatus = 'pending' | 'uploading' | 'error' | 'rejected'

export type UploadEntry = {
    localId: string
    file: File
    status: UploadStatus
    /** 0..100 while uploading. */
    progress: number
    /** Why it failed (server error) or was refused (client check). */
    message?: string
}

type Options = {
    date: TasksDate
    /**
     * The task the files belong to, or `null` while the task does not exist yet
     * (creating a task): files are then queued and uploaded by `uploadPending`
     * once the server has given the task an id.
     */
    taskId: string | null
    initialAttachments?: TaskAttachment[]
}

let counter = 0
const nextLocalId = () => `upload-${Date.now()}-${++counter}`

/**
 * Holds the attachments of one task form: the ones already stored and the
 * uploads in flight / queued / failed.
 *
 * Uploads run one after another so the per-task limit can't be exceeded by a
 * burst of parallel requests, and so progress stays readable.
 */
export const useTaskAttachments = ({
    date,
    taskId,
    initialAttachments,
}: Options) => {
    const dispatch = useAppDispatch()
    const [saved, setSaved] = useState<TaskAttachment[]>(
        initialAttachments ?? []
    )
    const [uploads, setUploads] = useState<UploadEntry[]>([])
    const [isDeleting, setIsDeleting] = useState<string | null>(null)

    // Mirrors `saved` so async callbacks can compute the next list without
    // dispatching from inside a state updater.
    const savedRef = useRef(saved)
    savedRef.current = saved
    const uploadsRef = useRef<UploadEntry[]>([])
    const queueRef = useRef<Promise<void>>(Promise.resolve())
    const abortRef = useRef(new Map<string, AbortController>())
    const mountedRef = useRef(true)

    useEffect(() => {
        // The Map instance never changes, so it is safe to capture here.
        const controllers = abortRef.current
        mountedRef.current = true
        return () => {
            mountedRef.current = false
            controllers.forEach((controller) => controller.abort())
            controllers.clear()
        }
    }, [])

    /** Single writer for the upload list: keeps state and the ref in sync. */
    const updateUploads = useCallback(
        (update: (entries: UploadEntry[]) => UploadEntry[]) => {
            uploadsRef.current = update(uploadsRef.current)
            setUploads(uploadsRef.current)
        },
        []
    )

    const patchEntry = useCallback(
        (localId: string, patch: Partial<UploadEntry>) =>
            updateUploads((entries) =>
                entries.map((entry) =>
                    entry.localId === localId ? { ...entry, ...patch } : entry
                )
            ),
        [updateUploads]
    )

    const publish = useCallback(
        (attachments: TaskAttachment[], id: string) => {
            savedRef.current = attachments
            setSaved(attachments)
            dispatch(setTaskAttachments({ date, taskId: id, attachments }))
        },
        [date, dispatch]
    )

    /** Uploads one queued file; resolves to true when it was stored. */
    const runUpload = useCallback(
        async (entry: UploadEntry, id: string) => {
            const controller = new AbortController()
            abortRef.current.set(entry.localId, controller)
            patchEntry(entry.localId, {
                status: 'uploading',
                progress: 0,
                message: undefined,
            })

            const result = await uploadTaskAttachment(id, entry.file, {
                signal: controller.signal,
                onProgress: (progress) =>
                    patchEntry(entry.localId, { progress }),
            })
            abortRef.current.delete(entry.localId)
            if (!mountedRef.current) return result.success

            if (result.success) {
                updateUploads((entries) =>
                    entries.filter((item) => item.localId !== entry.localId)
                )
                publish([...savedRef.current, result.data], id)
                return true
            }

            patchEntry(entry.localId, {
                status: 'error',
                message: result.errors?.message,
            })
            return false
        },
        [patchEntry, publish, updateUploads]
    )

    const enqueue = useCallback(
        (entry: UploadEntry, id: string) => {
            const result = queueRef.current.then(() => runUpload(entry, id))
            // Keep the chain alive (and silent) whatever this upload does.
            queueRef.current = result.then(
                () => undefined,
                () => undefined
            )
            return result
        },
        [runUpload]
    )

    /**
     * Validates picked files, keeping the ones that fit. Rejected files stay in
     * the list with the reason so the user sees what happened.
     *
     * @returns the messages for files that were refused outright.
     */
    const selectFiles = useCallback(
        (files: File[]) => {
            const messages: string[] = []
            const accepted: UploadEntry[] = []
            const rejected: UploadEntry[] = []

            for (const file of files) {
                const error = validateAttachmentFile(file)
                if (error) {
                    messages.push(error)
                    rejected.push({
                        localId: nextLocalId(),
                        file,
                        status: 'rejected',
                        progress: 0,
                        message: error,
                    })
                    continue
                }
                accepted.push({
                    localId: nextLocalId(),
                    file,
                    status: 'pending',
                    progress: 0,
                })
            }

            // Count only files that can still become attachments.
            const used =
                savedRef.current.length +
                uploadsRef.current.filter(
                    (entry) => entry.status !== 'rejected'
                ).length
            const { accepted: fits, error: limitError } = fitAttachments(
                used,
                accepted.length
            )
            const overflow = accepted.slice(fits)
            const queued = accepted.slice(0, fits)
            if (limitError) {
                messages.push(limitError)
                for (const entry of overflow) {
                    rejected.push({
                        ...entry,
                        status: 'rejected',
                        message: limitError,
                    })
                }
            }

            updateUploads((entries) => [...entries, ...queued, ...rejected])

            // With a task id we can upload right away; otherwise the files wait
            // for the task to be created.
            if (taskId) {
                for (const entry of queued) enqueue(entry, taskId)
            }

            return messages
        },
        [enqueue, taskId, updateUploads]
    )

    /** Uploads everything still queued, for a task that now has an id. */
    const uploadPending = useCallback(
        async (id: string) => {
            const pending = uploadsRef.current.filter(
                (entry) => entry.status === 'pending'
            )
            if (pending.length === 0) return { uploaded: 0, failed: 0 }

            const results = await Promise.all(
                pending.map((entry) => enqueue(entry, id))
            )
            const uploaded = results.filter(Boolean).length
            return { uploaded, failed: results.length - uploaded }
        },
        [enqueue]
    )

    const retryUpload = useCallback(
        (localId: string) => {
            const entry = uploadsRef.current.find(
                (item) => item.localId === localId
            )
            if (!entry || !taskId) return
            enqueue({ ...entry, status: 'pending' }, taskId)
        },
        [enqueue, taskId]
    )

    const removeUpload = useCallback(
        (localId: string) => {
            abortRef.current.get(localId)?.abort()
            abortRef.current.delete(localId)
            updateUploads((entries) =>
                entries.filter((entry) => entry.localId !== localId)
            )
        },
        [updateUploads]
    )

    /** Deletes an already stored attachment. */
    const deleteSaved = useCallback(
        async (attachmentId: string) => {
            if (!taskId) return { success: false, message: undefined }
            setIsDeleting(attachmentId)
            const result = await deleteTaskAttachment(taskId, attachmentId)
            if (mountedRef.current) setIsDeleting(null)
            if (result.success) {
                publish(
                    savedRef.current.filter(
                        (attachment) => attachment._id !== attachmentId
                    ),
                    taskId
                )
                return { success: true, message: undefined }
            }
            return { success: false, message: result.errors?.message }
        },
        [publish, taskId]
    )

    const reset = useCallback(
        (attachments: TaskAttachment[] = []) => {
            savedRef.current = attachments
            setSaved(attachments)
            updateUploads(() => [])
        },
        [updateUploads]
    )

    const activeUploads = uploads.filter((entry) => entry.status !== 'rejected')

    return {
        saved,
        uploads,
        isDeleting,
        totalCount: saved.length + activeUploads.length,
        hasPending: uploads.some((entry) => entry.status === 'pending'),
        isUploading: uploads.some((entry) => entry.status === 'uploading'),
        selectFiles,
        uploadPending,
        retryUpload,
        removeUpload,
        deleteSaved,
        reset,
    }
}

export type TaskAttachmentsController = ReturnType<typeof useTaskAttachments>
