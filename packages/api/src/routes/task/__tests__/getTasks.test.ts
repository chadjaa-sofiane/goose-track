import request from 'supertest'
import { it, describe, expect, beforeAll, afterEach, afterAll } from 'bun:test'
import { app, mongooseConnection } from '@/index'
import {
    TASKS_PATH as path,
    cleanupTasksAndUsers,
    createTaskFor,
    createUserWithToken,
} from './helpers'

describe('getTasks', () => {
    beforeAll(async () => {
        await mongooseConnection.connect()
    })

    afterEach(cleanupTasksAndUsers)

    afterAll(async () => {
        await mongooseConnection.disconnect()
    })

    it('should reject unauthenticated requests', async () => {
        const response = await request(app).get(path).query({
            start: '2024-01-01T00:00:00.000Z',
            end: '2024-01-31T23:59:59.999Z',
        })
        expect(response.status).toBe(401)
    })

    it('should return 400 when start or end is missing', async () => {
        const { cookie } = await createUserWithToken('johndoe@email.com')
        const response = await request(app)
            .get(path)
            .set('Cookie', cookie)
            .query({ start: '2024-01-01T00:00:00.000Z' })
        expect(response.status).toBe(400)
    })

    it('should return 400 when dates are not ISO datetimes', async () => {
        const { cookie } = await createUserWithToken('johndoe@email.com')
        const response = await request(app)
            .get(path)
            .set('Cookie', cookie)
            .query({ start: '2024-01-01', end: '2024-01-31' })
        expect(response.status).toBe(400)
    })

    it('should return 400 when end is before start', async () => {
        const { cookie } = await createUserWithToken('johndoe@email.com')
        const response = await request(app)
            .get(path)
            .set('Cookie', cookie)
            .query({
                start: '2024-02-01T00:00:00.000Z',
                end: '2024-01-01T00:00:00.000Z',
            })
        expect(response.status).toBe(400)
    })

    it('should return only the tasks inside the range, sorted by date', async () => {
        const { user, cookie } = await createUserWithToken('johndoe@email.com')

        await createTaskFor(user._id, { title: 'before the range', date: new Date('2023-12-31T00:00:00.000Z') })
        await createTaskFor(user._id, { title: 'late in january', date: new Date('2024-01-20T00:00:00.000Z') })
        await createTaskFor(user._id, { title: 'early in january', date: new Date('2024-01-05T00:00:00.000Z') })
        await createTaskFor(user._id, { title: 'after the range', date: new Date('2024-02-01T00:00:00.000Z') })

        const response = await request(app)
            .get(path)
            .set('Cookie', cookie)
            .query({
                start: '2024-01-01T00:00:00.000Z',
                end: '2024-01-31T23:59:59.999Z',
            })

        expect(response.status).toBe(200)
        expect(response.body.success).toBe(true)
        expect(response.body.errors).toBeNull()
        expect(response.body.data).toHaveLength(2)
        expect(response.body.data.map((t: { title: string }) => t.title)).toEqual([
            'early in january',
            'late in january',
        ])
    })

    it('should include tasks on the range boundaries', async () => {
        const { user, cookie } = await createUserWithToken('johndoe@email.com')

        await createTaskFor(user._id, { title: 'on the start boundary', date: new Date('2024-01-01T00:00:00.000Z') })
        await createTaskFor(user._id, { title: 'on the end boundary', date: new Date('2024-01-31T00:00:00.000Z') })

        const response = await request(app)
            .get(path)
            .set('Cookie', cookie)
            .query({
                start: '2024-01-01T00:00:00.000Z',
                end: '2024-01-31T00:00:00.000Z',
            })

        expect(response.status).toBe(200)
        expect(response.body.data).toHaveLength(2)
    })

    it("should not return other users' tasks", async () => {
        const { user: owner } = await createUserWithToken('owner@email.com')
        const { cookie: otherCookie } = await createUserWithToken('other@email.com')

        await createTaskFor(owner._id, { date: new Date('2024-01-10T00:00:00.000Z') })

        const response = await request(app)
            .get(path)
            .set('Cookie', otherCookie)
            .query({
                start: '2024-01-01T00:00:00.000Z',
                end: '2024-01-31T23:59:59.999Z',
            })

        expect(response.status).toBe(200)
        expect(response.body.success).toBe(true)
        expect(response.body.data).toEqual([])
    })
})
