import { cn } from '@/lib/utils'
import { type ComponentPropsWithoutRef, forwardRef, useId } from 'react'

interface TextAreaFieldProps extends ComponentPropsWithoutRef<'textarea'> {
    label: string
    name: string
    /** Error to show under the field. */
    message?: string
    /** Shows a "used / max" counter. Not enforced: validation reports it. */
    maxLength?: number
    /** Current length, for the counter. */
    length?: number
}

/**
 * Multi-line counterpart of `InputField` (same label, border and error
 * styling). The length limit is only *displayed*: enforcing it with the
 * native `maxlength` would silently cut pasted text, so validation reports it
 * instead.
 */
const TextAreaField = forwardRef<HTMLTextAreaElement, TextAreaFieldProps>(
    (
        { label, name, message, maxLength, length = 0, className, ...rest },
        ref
    ) => {
        const id = useId()
        const messageId = useId()
        const counterId = useId()
        const error = Boolean(message)
        const overLimit = maxLength !== undefined && length > maxLength

        return (
            <div className={cn('flex flex-col gap-y-2', className)}>
                <label
                    htmlFor={id}
                    className={cn(
                        'dark:text-[#62636a] text-opacity-50 text-sm first-letter:uppercase',
                        { 'text-error': error }
                    )}
                >
                    {label}
                </label>
                <textarea
                    ref={ref}
                    id={id}
                    name={name}
                    {...rest}
                    aria-invalid={error || undefined}
                    aria-describedby={
                        [error ? messageId : null, maxLength ? counterId : null]
                            .filter(Boolean)
                            .join(' ') || undefined
                    }
                    className={cn(
                        'min-h-[6rem] w-full resize-y rounded-lg border border-text border-opacity-25 bg-transparent px-[1.125em] py-3 font-medium outline-none',
                        { 'border-error': error }
                    )}
                />
                <div className="flex justify-between gap-x-3 px-[1.125em] text-xs">
                    <span
                        role={error ? 'alert' : undefined}
                        id={messageId}
                        data-testid={`error-message-${name}`}
                        className="text-error"
                    >
                        {message}
                    </span>
                    {maxLength !== undefined && (
                        <span
                            id={counterId}
                            className={cn('shrink-0 text-text/50', {
                                'text-error': overLimit,
                            })}
                        >
                            {length}/{maxLength}
                        </span>
                    )}
                </div>
            </div>
        )
    }
)

TextAreaField.displayName = 'TextAreaField'

export default TextAreaField
