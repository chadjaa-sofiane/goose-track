import request from 'supertest'
import { it, describe, expect, beforeAll, afterEach, afterAll } from 'bun:test'
import { app, mongooseConnection } from '@/index'
import Task from '@/models/task'
import {
    TASKS_PATH as path,
    cleanupTasksAndUsers,
    createUserWithToken,
    validTaskBody,
} from './helpers'

describe('createTask', () => {
    beforeAll(async () => {
        await mongooseConnection.connect()
    })

    afterEach(cleanupTasksAndUsers)

    afterAll(async () => {
        await mongooseConnection.disconnect()
    })

    it('should reject unauthenticated requests', async () => {
        const response = await request(app).post(path).send(validTaskBody)
        expect(response.status).toBe(401)
        expect(await Task.countDocuments()).toBe(0)
    })

    it('should create a task owned by the logged-in user', async () => {
        const { user, cookie } = await createUserWithToken('johndoe@email.com')

        const response = await request(app)
            .post(path)
            .set('Cookie', cookie)
            .send({ ...validTaskBody, container: 'progress list' })

        expect(response.status).toBe(201)
        expect(response.body.success).toBe(true)
        expect(response.body.errors).toBeNull()
        expect(response.body.data).toMatchObject({
            title: validTaskBody.title,
            start: validTaskBody.start,
            end: validTaskBody.end,
            priority: validTaskBody.priority,
            container: 'progress list',
            userId: user._id.toString(),
        })
        expect(new Date(response.body.data.date).toISOString()).toBe(
            validTaskBody.date
        )
        expect(response.body.data._id).toBeDefined()
        expect(response.body.data.createdAt).toBeDefined()

        const saved = await Task.findById(response.body.data._id)
        expect(saved).not.toBeNull()
        expect(saved?.userId.toString()).toBe(user._id.toString())
    })

    it('should default the container to "to do list"', async () => {
        const { cookie } = await createUserWithToken('johndoe@email.com')

        const response = await request(app)
            .post(path)
            .set('Cookie', cookie)
            .send(validTaskBody)

        expect(response.status).toBe(201)
        expect(response.body.data.container).toBe('to do list')
    })

    it('should take the owner from the token, not from the request body', async () => {
        const { user } = await createUserWithToken('owner@email.com')
        const { user: other, cookie } = await createUserWithToken(
            'other@email.com'
        )

        const response = await request(app)
            .post(path)
            .set('Cookie', cookie)
            .send({ ...validTaskBody, userId: user._id.toString() })

        expect(response.status).toBe(201)
        expect(response.body.data.userId).toBe(other._id.toString())
    })

    it('should validate the body', async () => {
        const { cookie } = await createUserWithToken('johndoe@email.com')

        const invalidBodies = [
            { ...validTaskBody, title: 'abc' }, // too short
            { ...validTaskBody, title: 'a'.repeat(101) }, // too long
            { ...validTaskBody, start: '25:00' }, // invalid time
            { ...validTaskBody, end: '9:00' }, // invalid time format
            { ...validTaskBody, start: '12:00', end: '10:00' }, // end before start
            { ...validTaskBody, start: '10:00', end: '10:00' }, // end equal to start
            { ...validTaskBody, priority: 'urgent' }, // invalid priority
            { ...validTaskBody, date: '2024-01-10' }, // not an ISO datetime
            { ...validTaskBody, container: '' }, // empty container
            { title: 'missing everything else' },
        ]

        for (const body of invalidBodies) {
            const response = await request(app)
                .post(path)
                .set('Cookie', cookie)
                .send(body)
            expect(response.status).toBe(400)
            expect(response.body.issues).toBeDefined()
            expect(response.body.issues.length).toBeGreaterThanOrEqual(1)
        }
        expect(await Task.countDocuments()).toBe(0)
    })
})
