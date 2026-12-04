import UserIcon from '@/assets/user.svg?react'
import PlusIcon from '@/assets/plus.svg?react'
import { cn } from '@/lib/utils'
import { ACCEPTED_IMAGE_INPUT } from '@/lib/image'

interface ProfileImageUploaderProps {
    /** Called with the picked file (or `null` when the picker was cancelled). */
    onFileSelect?: (file: File | null) => void
    className?: string
    src?: string | null
    alt?: string
    /** Disables the picker (e.g. while an upload is in flight). */
    disabled?: boolean
    /** Shows a spinner over the image. */
    loading?: boolean
    /** Mime types accepted by the file picker. */
    accept?: string
}

const INPUT_ID = 'profile_image_uploader'

const ProfileImageUploader = ({
    onFileSelect,
    className = '',
    src = null,
    alt = 'user profile',
    disabled = false,
    loading = false,
    accept = ACCEPTED_IMAGE_INPUT,
}: ProfileImageUploaderProps) => {
    const handleChange: React.ChangeEventHandler<HTMLInputElement> = (
        event
    ) => {
        const file = event.target.files?.[0] ?? null
        onFileSelect?.(file)
        // Reset so picking the same file again re-triggers `change`.
        event.target.value = ''
    }

    return (
        <>
            <input
                onChange={handleChange}
                type="file"
                accept={accept}
                hidden
                disabled={disabled}
                id={INPUT_ID}
                aria-label="Upload profile image"
                data-testid="profile-image-input"
            />
            <label
                htmlFor={INPUT_ID}
                className={cn(
                    'relative w-[7.75em] h-[7.75em] block p-[2.375em] border-2 border-accents-1 rounded-full transition-transform overflow-visible',
                    disabled
                        ? 'cursor-not-allowed opacity-70'
                        : 'cursor-pointer hover:scale-105',
                    className
                )}
            >
                {src ? (
                    <img
                        src={src}
                        alt={alt}
                        className="absolute inset-0 h-full w-full rounded-full object-cover"
                    />
                ) : (
                    <UserIcon className="fill-accents-1 dark:fill-accents-3" />
                )}
                {loading && (
                    <span
                        role="status"
                        aria-label="Uploading image"
                        className="absolute inset-0 flex items-center justify-center rounded-full bg-black/40"
                    >
                        <span className="h-8 w-8 animate-spin rounded-full border-4 border-white/40 border-t-white" />
                    </span>
                )}
                <div className="absolute -bottom-2 right-6 bg-accents-1 rounded-full p-[3px]">
                    <PlusIcon />
                </div>
            </label>
        </>
    )
}

export default ProfileImageUploader
