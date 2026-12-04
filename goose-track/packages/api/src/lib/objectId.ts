import { z } from 'zod'

/**
 * A MongoDB ObjectId as it appears in URLs: exactly 24 hex characters.
 *
 * Deliberately stricter than `Types.ObjectId.isValid`, which also accepts any
 * 12-character string (e.g. "hello world!") that then fails to cast and turns
 * into a 500. Use it for `:id` route params so bad ids are a clean 400.
 */
export const objectIdSchema = z
    .string()
    .regex(/^[a-f0-9]{24}$/i, 'please provide a valid id')
