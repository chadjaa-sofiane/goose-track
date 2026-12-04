import { fetchTaskAttachmentBlob } from '@/api/attachmentsApi'

/**
 * Object URLs for stored attachments, shared by everything that displays the
 * same file (a thumbnail and the full preview), so each file is downloaded
 * once while it is on screen.
 *
 * Attachments live in a private bucket and are served by the API as downloads,
 * so the only way to *show* one is to fetch the bytes and use a `blob:` URL.
 *
 * Entries are reference-counted: the last `release()` aborts a pending
 * download or revokes the URL. That happens one tick later, so a consumer that
 * unmounts and immediately mounts again (React StrictMode in development, or a
 * thumbnail handing over to the preview) reuses the entry instead of
 * downloading the file twice.
 */

export type AttachmentUrlResult = { url: string } | { error: string }

type Entry = {
    refs: number
    promise: Promise<AttachmentUrlResult>
    url?: string
    controller: AbortController
    releaseTimer?: ReturnType<typeof setTimeout>
}

const entries = new Map<string, Entry>()

const keyOf = (taskId: string, attachmentId: string) =>
    `${taskId}/${attachmentId}`

const dispose = (key: string, entry: Entry) => {
    entry.controller.abort()
    if (entry.url) URL.revokeObjectURL(entry.url)
    if (entries.get(key) === entry) entries.delete(key)
}

export const acquireAttachmentUrl = (taskId: string, attachmentId: string) => {
    const key = keyOf(taskId, attachmentId)
    let entry = entries.get(key)

    if (entry) {
        clearTimeout(entry.releaseTimer)
        entry.releaseTimer = undefined
    } else {
        const controller = new AbortController()
        const created: Entry = {
            refs: 0,
            controller,
            promise: fetchTaskAttachmentBlob(taskId, attachmentId, {
                signal: controller.signal,
            }).then((result): AttachmentUrlResult => {
                if (!result.success) {
                    // Forget failures so that a later attempt downloads again.
                    if (entries.get(key) === created) entries.delete(key)
                    return {
                        error:
                            result.errors?.message ??
                            'Could not load this file.',
                    }
                }
                // Everyone let go while it was downloading: don't create a
                // URL that nothing would ever revoke.
                if (controller.signal.aborted) {
                    return { error: 'Cancelled.' }
                }
                created.url = URL.createObjectURL(result.data)
                return { url: created.url }
            }),
        }
        entry = created
        entries.set(key, entry)
    }

    const acquired = entry
    acquired.refs += 1
    let released = false

    return {
        promise: acquired.promise,
        release: () => {
            if (released) return
            released = true
            acquired.refs -= 1
            if (acquired.refs > 0) return
            acquired.releaseTimer = setTimeout(() => {
                if (acquired.refs === 0) dispose(key, acquired)
            }, 0)
        },
    }
}

/** Test helper: drop every cached URL immediately. */
export const resetAttachmentUrlCache = () => {
    for (const [key, entry] of entries) {
        clearTimeout(entry.releaseTimer)
        dispose(key, entry)
    }
}
