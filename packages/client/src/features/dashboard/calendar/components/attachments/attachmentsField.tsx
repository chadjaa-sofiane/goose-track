import { useRef, useState } from 'react'
import { useToast } from '@/components/toast/toastProvider'
import PlusIcon from '@/assets/plus.svg?react'
import TrashIcon from '@/features/dashboard/assets/trash.svg?react'
import {
    ACCEPTED_ATTACHMENT_INPUT,
    MAX_ATTACHMENTS_PER_TASK,
    MAX_ATTACHMENT_SIZE_MB,
    canPreview,
    formatFileSize,
} from '@/lib/attachment'
import type { TaskAttachment } from '@/api/attachmentsApi'
import AttachmentPreview, { type PreviewTarget } from './attachmentPreview'
import AttachmentThumbnail from './attachmentThumbnail'
import type {
    TaskAttachmentsController,
    UploadEntry,
} from './useTaskAttachments'

interface AttachmentsFieldProps {
    controller: TaskAttachmentsController
    /** `null` while the task is being created – files are uploaded on save. */
    taskId: string | null
    disabled?: boolean
    /** Shown instead of the hint line while the field is disabled. */
    disabledHint?: string
}

const Row = ({
    children,
    tone = 'normal',
}: {
    children: React.ReactNode
    tone?: 'normal' | 'error'
}) => (
    <li
        className={
            'flex flex-col gap-y-2 rounded-lg border px-3 py-2 ' +
            (tone === 'error'
                ? 'border-error/60 bg-error/10'
                : 'border-accents-4 bg-accents-5/30')
        }
    >
        {children}
    </li>
)

const AttachmentsField = ({
    controller,
    taskId,
    disabled = false,
    disabledHint,
}: AttachmentsFieldProps) => {
    const inputRef = useRef<HTMLInputElement>(null)
    const [preview, setPreview] = useState<PreviewTarget | null>(null)
    const { pushToast } = useToast()
    const {
        saved,
        uploads,
        totalCount,
        isDeleting,
        selectFiles,
        retryUpload,
        removeUpload,
        deleteSaved,
    } = controller

    const isFull = totalCount >= MAX_ATTACHMENTS_PER_TASK

    const handleChange: React.ChangeEventHandler<HTMLInputElement> = (
        event
    ) => {
        const files = Array.from(event.target.files ?? [])
        // Reset so picking the same file again re-triggers `change`.
        event.target.value = ''
        if (files.length === 0) return

        const messages = selectFiles(files)
        for (const message of messages) pushToast(message, 'error')
    }

    const handleDelete = async (attachment: TaskAttachment) => {
        const result = await deleteSaved(attachment._id)
        if (!result.success) {
            pushToast(
                result.message ??
                    'Could not remove the file. Please try again.',
                'error'
            )
        }
    }

    const previewSaved = (attachment: TaskAttachment) => {
        if (!taskId) return
        setPreview({
            name: attachment.name,
            mimeType: attachment.mimeType,
            size: attachment.size,
            source: {
                kind: 'saved',
                taskId,
                attachmentId: attachment._id,
            },
        })
    }

    const previewLocal = (entry: UploadEntry) =>
        setPreview({
            name: entry.file.name,
            mimeType: entry.file.type || entry.file.name,
            size: entry.file.size,
            source: { kind: 'local', file: entry.file },
        })

    return (
        <section
            className="flex flex-col gap-y-2"
            data-testid="attachments-field"
        >
            <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-text/80">
                    Attachments{' '}
                    <span className="font-normal text-text/55">
                        ({totalCount}/{MAX_ATTACHMENTS_PER_TASK})
                    </span>
                </span>
                <button
                    type="button"
                    onClick={() => inputRef.current?.click()}
                    disabled={disabled || isFull}
                    className="flex items-center gap-x-1.5 rounded-lg border border-accents-4 px-2.5 py-1.5 text-sm text-text transition-colors enabled:hover:bg-accents-5/60 disabled:cursor-not-allowed disabled:opacity-50"
                >
                    <PlusIcon /> Add files
                </button>
            </div>

            <input
                ref={inputRef}
                type="file"
                multiple
                hidden
                accept={ACCEPTED_ATTACHMENT_INPUT}
                disabled={disabled || isFull}
                onChange={handleChange}
                aria-label="Add attachments"
                data-testid="attachments-input"
            />

            {(saved.length > 0 || uploads.length > 0) && (
                <ul className="flex max-h-[28rem] flex-col gap-y-2 overflow-y-auto">
                    {saved.map((attachment) => (
                        <Row key={attachment._id}>
                            <div className="flex items-center justify-between gap-x-3">
                                <div className="flex min-w-0 items-center gap-x-3">
                                    <AttachmentThumbnail
                                        name={attachment.name}
                                        mimeType={attachment.mimeType}
                                        source={
                                            taskId
                                                ? {
                                                      kind: 'saved',
                                                      taskId,
                                                      attachmentId:
                                                          attachment._id,
                                                  }
                                                : null
                                        }
                                        onOpen={
                                            canPreview(attachment.mimeType)
                                                ? () => previewSaved(attachment)
                                                : undefined
                                        }
                                    />
                                    <div className="min-w-0">
                                        <p
                                            className="truncate text-sm text-text"
                                            title={attachment.name}
                                        >
                                            {attachment.name}
                                        </p>
                                        <p className="text-xs text-text/55">
                                            {formatFileSize(attachment.size)}
                                        </p>
                                    </div>
                                </div>
                                <div className="flex shrink-0 items-center gap-x-2">
                                    {canPreview(attachment.mimeType) && (
                                        <button
                                            type="button"
                                            onClick={() =>
                                                previewSaved(attachment)
                                            }
                                            className="rounded-md border border-accents-4 px-2 py-1 text-xs text-text transition-colors hover:bg-accents-5/60"
                                        >
                                            Preview
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        onClick={() => handleDelete(attachment)}
                                        disabled={
                                            disabled ||
                                            isDeleting === attachment._id
                                        }
                                        aria-label={`Remove ${attachment.name}`}
                                        className="cursor-pointer transition-transform hover:scale-110 disabled:opacity-50"
                                    >
                                        <TrashIcon />
                                    </button>
                                </div>
                            </div>
                        </Row>
                    ))}

                    {uploads.map((entry) => {
                        const failed =
                            entry.status === 'error' ||
                            entry.status === 'rejected'
                        return (
                            <Row
                                key={entry.localId}
                                tone={failed ? 'error' : 'normal'}
                            >
                                <div className="flex items-center justify-between gap-x-3">
                                    <div className="flex min-w-0 items-center gap-x-3">
                                        <AttachmentThumbnail
                                            name={entry.file.name}
                                            mimeType={entry.file.type}
                                            // Files refused by the checks are never
                                            // read, not even for a thumbnail.
                                            source={
                                                entry.status === 'rejected'
                                                    ? null
                                                    : {
                                                          kind: 'local',
                                                          file: entry.file,
                                                      }
                                            }
                                        />
                                        <div className="min-w-0">
                                            <p
                                                className="truncate text-sm text-text"
                                                title={entry.file.name}
                                            >
                                                {entry.file.name}
                                            </p>
                                            <p className="text-xs text-text/55">
                                                {formatFileSize(
                                                    entry.file.size
                                                )}
                                                {entry.status === 'pending' &&
                                                    ' · waiting for the task to be saved'}
                                                {entry.status === 'uploading' &&
                                                    ` · uploading ${entry.progress}%`}
                                            </p>
                                        </div>
                                    </div>
                                    <div className="flex shrink-0 items-center gap-x-2">
                                        {entry.status === 'pending' &&
                                            canPreview(
                                                entry.file.type ||
                                                    entry.file.name
                                            ) && (
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        previewLocal(entry)
                                                    }
                                                    className="rounded-md border border-accents-4 px-2 py-1 text-xs text-text transition-colors hover:bg-accents-5/60"
                                                >
                                                    Preview
                                                </button>
                                            )}
                                        {entry.status === 'error' && taskId && (
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    retryUpload(entry.localId)
                                                }
                                                className="rounded-md border border-accents-4 px-2 py-1 text-xs text-text transition-colors hover:bg-accents-5/60"
                                            >
                                                Retry
                                            </button>
                                        )}
                                        <button
                                            type="button"
                                            onClick={() =>
                                                removeUpload(entry.localId)
                                            }
                                            aria-label={
                                                entry.status === 'uploading'
                                                    ? `Cancel upload of ${entry.file.name}`
                                                    : `Remove ${entry.file.name} from the list`
                                            }
                                            className="cursor-pointer transition-transform hover:scale-110"
                                        >
                                            <TrashIcon />
                                        </button>
                                    </div>
                                </div>

                                {entry.status === 'uploading' && (
                                    <div
                                        role="progressbar"
                                        aria-label={`Uploading ${entry.file.name}`}
                                        aria-valuenow={entry.progress}
                                        aria-valuemin={0}
                                        aria-valuemax={100}
                                        className="h-1.5 w-full overflow-hidden rounded-full bg-accents-4"
                                    >
                                        <div
                                            className="h-full rounded-full bg-accents-1 transition-[width] duration-200"
                                            style={{
                                                width: `${entry.progress}%`,
                                            }}
                                        />
                                    </div>
                                )}

                                {failed && entry.message && (
                                    <p
                                        role="alert"
                                        className="text-xs text-error"
                                    >
                                        {entry.message}
                                    </p>
                                )}
                            </Row>
                        )
                    })}
                </ul>
            )}

            <p className="text-xs text-text/50">
                {disabled && disabledHint
                    ? disabledHint
                    : `Up to ${MAX_ATTACHMENTS_PER_TASK} files, ${MAX_ATTACHMENT_SIZE_MB} MB each. Images, PDF, text, Office documents and zip.`}
            </p>

            <AttachmentPreview
                target={preview}
                onClose={() => setPreview(null)}
            />
        </section>
    )
}

export default AttachmentsField
