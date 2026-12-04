import { describe, it, expect } from 'vitest'
import {
    DESCRIPTION_PREVIEW_LENGTH,
    getDescriptionPreview,
} from '../taskDescription'

describe('getDescriptionPreview', () => {
    it('returns short text unchanged', () => {
        expect(getDescriptionPreview('Call Ana about the report')).toBe(
            'Call Ana about the report'
        )
    })

    it('collapses line breaks and repeated whitespace into single spaces', () => {
        expect(getDescriptionPreview('  Steps:\n1. draft\n\n2.\tsend  ')).toBe(
            'Steps: 1. draft 2. send'
        )
    })

    it('cuts long text at a word boundary and adds an ellipsis', () => {
        const text = 'word '.repeat(60).trim() // 299 chars
        const preview = getDescriptionPreview(text)

        expect(preview.endsWith('…')).toBe(true)
        expect(preview.length).toBeLessThanOrEqual(
            DESCRIPTION_PREVIEW_LENGTH + 1
        )
        // no half words
        expect(
            preview
                .slice(0, -1)
                .split(' ')
                .every((w) => w === 'word')
        ).toBe(true)
    })

    it('hard-cuts a single very long word (e.g. a URL)', () => {
        const url = `https://example.com/${'a'.repeat(300)}`
        const preview = getDescriptionPreview(url, 40)

        expect(preview).toBe(`${url.slice(0, 40)}…`)
    })

    it('respects a custom length', () => {
        expect(getDescriptionPreview('one two three four', 9)).toBe('one two…')
    })
})
