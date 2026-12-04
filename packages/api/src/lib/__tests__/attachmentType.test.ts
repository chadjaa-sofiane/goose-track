import { it, describe, expect } from 'bun:test'
import {
    detectAttachmentType,
    getExtension,
    isAllowedAttachmentName,
    sanitizeFileName,
} from '../attachmentType'

const pad = (bytes: number[]) => Buffer.from([...bytes, ...Array(16).fill(0)])

const png = pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const jpeg = pad([0xff, 0xd8, 0xff, 0xe0])
const zip = pad([0x50, 0x4b, 0x03, 0x04])
const ole = pad([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])
const pdf = Buffer.from('%PDF-1.7\n%âãÏÓ\n1 0 obj')

describe('attachmentType', () => {
    it('reads the extension case-insensitively, ignoring directories', () => {
        expect(getExtension('Report.PDF')).toBe('pdf')
        expect(getExtension('a/b\\c.tar.zip')).toBe('zip')
        expect(getExtension('no-extension')).toBe('')
        expect(getExtension('.bashrc')).toBe('')
    })

    it('allows only listed extensions', () => {
        for (const name of [
            'a.pdf',
            'a.md',
            'a.csv',
            'a.docx',
            'a.xls',
            'a.zip',
            'a.jpeg',
        ]) {
            expect(isAllowedAttachmentName(name)).toBe(true)
        }
        for (const name of [
            'a.html',
            'a.svg',
            'a.js',
            'a.exe',
            'a',
            'a.constructor',
            'a.__proto__',
        ]) {
            expect(isAllowedAttachmentName(name)).toBe(false)
        }
    })

    it('accepts content that matches the extension and returns the canonical type', () => {
        expect(detectAttachmentType('scan.png', png)).toEqual({
            extension: 'png',
            mimeType: 'image/png',
        })
        expect(detectAttachmentType('photo.JPG', jpeg)?.mimeType).toBe(
            'image/jpeg'
        )
        expect(detectAttachmentType('spec.pdf', pdf)?.mimeType).toBe(
            'application/pdf'
        )
        expect(detectAttachmentType('plan.docx', zip)?.mimeType).toBe(
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        )
        expect(detectAttachmentType('old.doc', ole)?.mimeType).toBe(
            'application/msword'
        )
        expect(detectAttachmentType('bundle.zip', zip)?.mimeType).toBe(
            'application/zip'
        )
        expect(
            detectAttachmentType('notes.md', Buffer.from('# Título ✓\n- item'))
                ?.mimeType
        ).toBe('text/markdown')
        expect(
            detectAttachmentType('data.csv', Buffer.from('a,b\n1,2'))?.mimeType
        ).toBe('text/csv')
    })

    it('rejects content that does not match the extension', () => {
        expect(detectAttachmentType('fake.pdf', png)).toBeNull()
        expect(detectAttachmentType('fake.png', jpeg)).toBeNull()
        expect(detectAttachmentType('fake.docx', pdf)).toBeNull()
        expect(detectAttachmentType('fake.doc', zip)).toBeNull()
        // binary data posing as text: NUL bytes / invalid UTF-8
        expect(detectAttachmentType('fake.txt', png)).toBeNull()
        expect(
            detectAttachmentType('fake.csv', Buffer.from([0xc3, 0x28]))
        ).toBeNull()
        // extension not on the list at all
        expect(
            detectAttachmentType('page.html', Buffer.from('<html>'))
        ).toBeNull()
    })

    it('sanitises file names', () => {
        expect(sanitizeFileName('../../etc/passwd.txt', 'txt')).toBe(
            'passwd.txt'
        )
        expect(sanitizeFileName('C:\\Users\\me\\plan.pdf', 'pdf')).toBe(
            'plan.pdf'
        )
        expect(sanitizeFileName('bad\r\nname\u0000.pdf', 'pdf')).toBe(
            'badname.pdf'
        )
        expect(sanitizeFileName('  résumé.pdf  ', 'pdf')).toBe('résumé.pdf')
        // NFD ("e" + combining accent) is normalised to NFC
        expect(sanitizeFileName('cafe\u0301.md', 'md')).toBe('caf\u00e9.md')
        expect(sanitizeFileName('', 'pdf')).toBe('attachment.pdf')
        expect(sanitizeFileName('.pdf', 'pdf')).toBe('attachment.pdf')

        const long = sanitizeFileName(`${'a'.repeat(300)}.pdf`, 'pdf')
        expect(long).toHaveLength(200)
        expect(long.endsWith('.pdf')).toBe(true)
    })
})
