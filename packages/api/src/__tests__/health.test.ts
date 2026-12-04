import { it, describe, expect } from 'bun:test'
import request from 'supertest'
import { app } from '@/index'

describe('GET /api/v1/health', () => {
    it('reports the running build without auth', async () => {
        const response = await request(app).get('/api/v1/health')

        expect(response.status).toBe(200)
        expect(response.body.status).toBe('ok')
        expect(response.body.features.avatarUpload).toBe(true)
        expect(response.body.storage.bucket).toBeString()
    })

    it('the avatar route is mounted (auth rejects, not a 404)', async () => {
        const response = await request(app).put('/api/v1/user/avatar')

        expect(response.status).toBe(401)
    })
})
