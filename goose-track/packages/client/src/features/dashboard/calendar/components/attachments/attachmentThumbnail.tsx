import { cn } from '@/lib/utils'
import { getFileExtension, isPreviewableImage } from '@/lib/attachment'
import { useAttachmentUrl, type AttachmentSource } from './useAttachmentUrl'

interface AttachmentThumbnailProps {
    name: string
    /** Verified type for stored files; the browser's guess (or '') for local ones. */
    mimeType: string
    /** Where to load an image from; `null` shows the type badge only. */
    source: AttachmentSource | null
    /** Opens the full preview; without it the tile is not interactive. */
    onOpen?: () => void
}

/**
 * A small square preview: the picture itself for images, otherwise a badge
 * with the file type (PDF, DOCX, …) so every row lines up the same way.
 */
const AttachmentThumbnail = ({
    name,
    mimeType,
    source,
    onOpen,
}: AttachmentThumbnailProps) => {
    const isImage = isPreviewableImage(mimeType) || isPreviewableImage(name)
    const { url, isLoading } = useAttachmentUrl(isImage ? source : null)
    const badge = (getFileExtension(name) || 'file').toUpperCase().slice(0, 4)

    const content =
        isImage && url ? (
            <img
                src={url}
                alt={`${name} thumbnail`}
                className="h-full w-full object-cover"
                data-testid="attachment-thumbnail"
            />
        ) : isImage && isLoading ? (
            <span
                role="status"
                aria-label={`Loading ${name} thumbnail`}
                className="h-full w-full animate-pulse bg-accents-4/60"
            />
        ) : (
            <span className="text-[10px] font-bold tracking-wide text-text/70">
                {badge}
            </span>
        )

    const className =
        'grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-md border border-accents-4 bg-accents-5/40'

    if (!onOpen) {
        return <div className={className}>{content}</div>
    }

    return (
        <button
            type="button"
            onClick={onOpen}
            aria-label={`Open ${name}`}
            className={cn(
                className,
                'cursor-pointer transition-transform hover:scale-105'
            )}
        >
            {content}
        </button>
    )
}

export default AttachmentThumbnail
