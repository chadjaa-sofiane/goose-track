import { useEffect, useState } from 'react'
import { acquireAttachmentUrl } from './attachmentUrlCache'

export type AttachmentSource =
    /** Already uploaded: fetched from the API (the bucket is private). */
    | { kind: 'saved'; taskId: string; attachmentId: string }
    /** Still only in the browser (queued or failed before reaching the task). */
    | { kind: 'local'; file: File }

type State = { url: string | null; error: string | null; isLoading: boolean }

const IDLE: State = { url: null, error: null, isLoading: false }

/**
 * A displayable URL for an attachment: a shared, cached `blob:` URL for stored
 * files (see attachmentUrlCache) or an object URL for a local File. Pass `null`
 * to load nothing.
 */
export const useAttachmentUrl = (source: AttachmentSource | null): State => {
    const [state, setState] = useState<State>(IDLE)

    // Depend on the values, not on the object: callers usually build `source`
    // inline, which would otherwise restart the effect on every render.
    const kind = source?.kind
    const taskId = source?.kind === 'saved' ? source.taskId : undefined
    const attachmentId =
        source?.kind === 'saved' ? source.attachmentId : undefined
    const file = source?.kind === 'local' ? source.file : undefined

    useEffect(() => {
        if (kind === 'local' && file) {
            const url = URL.createObjectURL(file)
            setState({ url, error: null, isLoading: false })
            return () => URL.revokeObjectURL(url)
        }

        if (kind === 'saved' && taskId && attachmentId) {
            let active = true
            setState({ url: null, error: null, isLoading: true })
            const { promise, release } = acquireAttachmentUrl(
                taskId,
                attachmentId
            )
            void promise.then((result) => {
                if (!active) return
                setState(
                    'url' in result
                        ? { url: result.url, error: null, isLoading: false }
                        : { url: null, error: result.error, isLoading: false }
                )
            })
            return () => {
                active = false
                release()
            }
        }

        setState(IDLE)
    }, [kind, taskId, attachmentId, file])

    return state
}
