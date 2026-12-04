import { it, describe, expect } from 'bun:test'
import { attachmentDisposition } from '../contentDisposition'

describe('attachmentDisposition', () => {
    it('keeps plain ASCII names as they are', () => {
        expect(attachmentDisposition('report-2024.pdf')).toBe(
            `attachment; filename="report-2024.pdf"; filename*=UTF-8''report-2024.pdf`
        )
    })

    it('adds an ASCII fallback and the exact UTF-8 name for non-ASCII names', () => {
        expect(attachmentDisposition('résumé.pdf')).toBe(
            `attachment; filename="r_sum_.pdf"; filename*=UTF-8''r%C3%A9sum%C3%A9.pdf`
        )
        expect(attachmentDisposition('日本.txt')).toBe(
            `attachment; filename="__.txt"; filename*=UTF-8''%E6%97%A5%E6%9C%AC.txt`
        )
    })

    it('cannot break out of the quoted string or the header', () => {
        const header = attachmentDisposition('a"b\\c (1)*\'.txt')
        expect(header).toBe(
            `attachment; filename="a_b_c (1)*'.txt"; filename*=UTF-8''a%22b%5Cc%20%281%29%2A%27.txt`
        )
    })

    it('always produces a pure-ASCII header value', () => {
        for (const name of ['résumé.pdf', '日本.txt', 'emoji 🎉.md', 'ß.csv']) {
            expect(/^[\x20-\x7e]*$/.test(attachmentDisposition(name))).toBe(
                true
            )
        }
    })
})
