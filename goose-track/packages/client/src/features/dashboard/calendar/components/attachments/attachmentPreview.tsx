import { Dialog, DialogContent } from '@/components/dialog'
import CloseIcon from '@/features/dashboard/assets/close.svg?react'
import { formatFileSize, isPreviewablePdf } from '@/lib/attachment'
import { useAttachmentUrl, type AttachmentSource } from './useAttachmentUrl'

export type PreviewTarget = {
    name: string
    mimeType: string
    size: number
    source: AttachmentSource
}

interface AttachmentPreviewProps {
    target: PreviewTarget | null
    onClose: () => void
}

/**
 * Shows an attachment inline: images as an `<img>`, PDFs in an `<iframe>`
 * (the browser's built-in reader).
 *
 * Both need a blob URL: attachments live in a private bucket and are served by
 * the API as a download (`Content-Disposition: attachment`), which a browser
 * would never render inline. The URL comes from the same cache as the
 * thumbnails, so an image that already has a thumbnail opens instantly.
 */
const AttachmentPreview = ({ target, onClose }: AttachmentPreviewProps) => {
    const { url, error, isLoading } = useAttachmentUrl(target?.source ?? null)

    if (!target) return null

    const isPdf =
        isPreviewablePdf(target.mimeType) || isPreviewablePdf(target.name)

    return (
        <Dialog open={Boolean(target)} setOpen={onClose}>
            <DialogContent className="relative flex h-[85vh] w-[56rem] max-w-[95vw] flex-col gap-y-3 p-5">
                <div className="flex items-start justify-between gap-x-4">
                    <div className="min-w-0">
                        <p
                            className="truncate font-semibold text-text"
                            title={target.name}
                        >
                            {target.name}
                        </p>
                        <p className="text-xs text-text/60">
                            {formatFileSize(target.size)}
                        </p>
                    </div>
                    <div className="flex items-center gap-x-3">
                        {url && (
                            <a
                                href={url}
                                download={target.name}
                                className="rounded-lg border border-accents-4 px-3 py-1.5 text-sm text-text transition-colors hover:bg-accents-5/60"
                            >
                                Download
                            </a>
                        )}
                        <button
                            type="button"
                            onClick={onClose}
                            aria-label="Close preview"
                            className="cursor-pointer transition-transform hover:scale-110"
                        >
                            <CloseIcon />
                        </button>
                    </div>
                </div>

                <div className="flex flex-1 items-center justify-center overflow-auto rounded-lg border border-accents-4 bg-accents-5/20">
                    {isLoading && (
                        <span role="status" className="text-sm text-text/70">
                            Loading preview…
                        </span>
                    )}
                    {error && (
                        <p role="alert" className="px-6 text-center text-error">
                            {error}
                        </p>
                    )}
                    {url &&
                        !error &&
                        (isPdf ? (
                            <iframe
                                src={url}
                                title={`${target.name} preview`}
                                className="h-full w-full rounded-lg"
                            />
                        ) : (
                            <img
                                src={url}
                                alt={target.name}
                                className="max-h-full max-w-full object-contain"
                            />
                        ))}
                </div>
            </DialogContent>
        </Dialog>
    )
}

export default AttachmentPreview
