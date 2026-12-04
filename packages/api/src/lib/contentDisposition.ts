/**
 * Builds an `attachment` Content-Disposition header (RFC 6266) that is always
 * pure ASCII: a sanitised `filename` fallback plus the exact UTF-8 name in
 * `filename*` (RFC 5987), which every current browser prefers.
 *
 * Why not Express's `res.attachment()`: for names that fit in ISO-8859-1
 * (e.g. "résumé.pdf") it emits the raw non-ASCII byte and no `filename*`.
 * Bun drops such headers entirely, and browsers decode them inconsistently.
 */
export const attachmentDisposition = (fileName: string) => {
    const fallback = fileName
        // non-printable-ASCII → "_", and nothing that could end the quoted string
        .replace(/[^\x20-\x7e]|["\\]/g, '_')

    // encodeURIComponent leaves ' ( ) * unescaped, but they are not RFC 5987
    // attr-chars.
    const encoded = encodeURIComponent(fileName).replace(
        /['()*]/g,
        (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`
    )

    return `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`
}
