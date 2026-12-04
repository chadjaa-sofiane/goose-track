/**
 * Task description rules, mirroring the API (TASK_DESCRIPTION_MAX_LENGTH in
 * packages/api/src/models/task.ts). The server trims the text and re-checks
 * the length regardless.
 */
export const TASK_DESCRIPTION_MAX_LENGTH = 2000

/** Default length of the one-glance preview shown on task cards. */
export const DESCRIPTION_PREVIEW_LENGTH = 120

/**
 * A short single-line preview: whitespace and line breaks collapse to single
 * spaces, and long text is cut at a word boundary with an ellipsis.
 */
export const getDescriptionPreview = (
    description: string,
    maxLength = DESCRIPTION_PREVIEW_LENGTH
) => {
    const flat = description.replace(/\s+/g, ' ').trim()
    if (flat.length <= maxLength) return flat

    const cut = flat.slice(0, maxLength)
    const lastSpace = cut.lastIndexOf(' ')
    // Prefer a word boundary, unless that would throw away most of the text.
    const end = lastSpace > maxLength * 0.6 ? lastSpace : maxLength
    return `${cut.slice(0, end).trimEnd()}…`
}
