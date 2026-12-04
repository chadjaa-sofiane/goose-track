import { RequestHandler } from 'express'
import { AnyZodObject } from 'zod'

const REQUEST_PARTS = ['body', 'query', 'params'] as const

/**
 * Middleware for validating request data against a Zod schema.
 *
 * On success the *parsed* values replace the raw ones on `req`, so handlers
 * only ever see what the schema declares: unknown keys are stripped (Zod's
 * default for `z.object`) and coercions/transforms are applied. Without this,
 * a handler spreading `req.body` into an update would also write fields the
 * schema never allowed (e.g. `userId`).
 *
 * Only the parts the schema actually defines are replaced; the others are left
 * untouched.
 *
 * @param {AnyZodObject} schema - The Zod schema to validate against.
 * @returns {RequestHandler} Express RequestHandler middleware.
 */

const validate =
    (schema: AnyZodObject): RequestHandler =>
    async (req, res, next) => {
        let parsed: Record<string, unknown>
        try {
            parsed = await schema.parseAsync({
                body: req.body,
                query: req.query,
                params: req.params,
            })
        } catch (error) {
            return res.status(400).json(error)
        }

        // Express 4 exposes these as plain, writable properties.
        const target = req as unknown as Record<string, unknown>
        for (const part of REQUEST_PARTS) {
            if (part in schema.shape) {
                target[part] = parsed[part]
            }
        }
        return next()
    }

export default validate
