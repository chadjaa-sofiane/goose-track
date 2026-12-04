import request from 'supertest'
import { it, describe, expect, beforeAll, afterEach, afterAll } from 'bun:test'
import { Types } from 'mongoose'
import { app, mongooseConnection } from '@/index'
import Task from '@/models/task'
import {
    TASKS_PATH,
    cleanupTasksAndUsers,
    createTaskFor,
    createUserWithToken,
    validTaskBody,
} from './helpers'

const pathFor = (id: string) => `${TASKS_PATH}/${id}`

describe('updateTask', () => {
    beforeAll(async () => {
        await mongooseConnection.connect()
    })

    afterEach(cleanupTasksAndUsers)

    afterAll(async () => {
        await mongooseConnection.disconnect()
    })

    it('should reject unauthenticated requests', async () => {
        const { user } = await createUserWithToken('johndoe@email.com')
        const task = await createTaskFor(user._id)

        const response = await request(app)
            .patch(pathFor(task._id.toString()))
            .send({ title: 'an updated title' })

        expect(response.status).toBe(401)
        expect((await Task.findById(task._id))?.title).toBe(validTaskBody.title)
    })

    it('should update only the provided fields of the task', async () => {
        const { user, cookie } = await createUserWithToken('johndoe@email.com')
        const task = await createTaskFor(user._id)

        const response = await request(app)
            .patch(pathFor(task._id.toString()))
            .set('Cookie', cookie)
            .send({ title: 'an updated title', priority: 'high' })

        expect(response.status).toBe(200)
        expect(response.body.success).toBe(true)
        expect(response.body.errors).toBeNull()
        expect(response.body.data).toMatchObject({
            _id: task._id.toString(),
            title: 'an updated title',
            priority: 'high',
            // untouched fields are preserved
            start: validTaskBody.start,
            end: validTaskBody.end,
            container: 'to do list',
            userId: user._id.toString(),
        })

        const saved = await Task.findById(task._id)
        expect(saved?.title).toBe('an updated title')
        expect(saved?.priority).toBe('high')
        expect(saved?.start).toBe(validTaskBody.start)
    })

    it('should update the date and the container (moving between containers)', async () => {
        const { user, cookie } = await createUserWithToken('johndoe@email.com')
        const task = await createTaskFor(user._id)
        const newDate = '2024-02-20T00:00:00.000Z'

        const response = await request(app)
            .patch(pathFor(task._id.toString()))
            .set('Cookie', cookie)
            .send({ date: newDate, container: 'done list' })

        expect(response.status).toBe(200)
        expect(response.body.data.container).toBe('done list')
        expect(new Date(response.body.data.date).toISOString()).toBe(newDate)

        const saved = await Task.findById(task._id)
        expect(saved?.date.toISOString()).toBe(newDate)
        expect(saved?.container).toBe('done list')
    })

    it("should not update a task that belongs to another user", async () => {
        const { user: owner } = await createUserWithToken('owner@email.com')
        const { cookie: otherCookie } = await createUserWithToken(
            'other@email.com'
        )
        const task = await createTaskFor(owner._id)

        const response = await request(app)
            .patch(pathFor(task._id.toString()))
            .set('Cookie', otherCookie)
            .send({ title: 'hijacked title' })

        expect(response.status).toBe(404)
        expect(response.body.success).toBe(false)
        expect(response.body.data).toBeNull()
        expect(response.body.errors).toEqual({ task: 'task not found' })

        const saved = await Task.findById(task._id)
        expect(saved?.title).toBe(validTaskBody.title)
        expect(saved?.userId.toString()).toBe(owner._id.toString())
    })

    it('should ignore a userId in the body (a task cannot be handed to another user)', async () => {
        const { user: owner, cookie } = await createUserWithToken(
            'owner@email.com'
        )
        const { user: other } = await createUserWithToken('other@email.com')
        const task = await createTaskFor(owner._id)

        const response = await request(app)
            .patch(pathFor(task._id.toString()))
            .set('Cookie', cookie)
            .send({ title: 'an updated title', userId: other._id.toString() })

        expect(response.status).toBe(200)
        expect(response.body.data.title).toBe('an updated title')
        expect(response.body.data.userId).toBe(owner._id.toString())

        const saved = await Task.findById(task._id)
        expect(saved?.userId.toString()).toBe(owner._id.toString())
        expect(await Task.countDocuments({ userId: other._id })).toBe(0)
    })

    it('should ignore fields that are not part of the update schema', async () => {
        const { user, cookie } = await createUserWithToken('johndoe@email.com')
        const task = await createTaskFor(user._id)

        const response = await request(app)
            .patch(pathFor(task._id.toString()))
            .set('Cookie', cookie)
            .send({
                priority: 'high',
                // server-managed: only the attachment endpoints may write it
                attachments: [{ key: 'avatars/someone-else/1.png', name: 'x' }],
            })

        expect(response.status).toBe(200)
        const saved = await Task.findById(task._id).lean()
        expect(saved?.priority).toBe('high')
        expect(saved?.attachments ?? []).toHaveLength(0)
    })

    it('should return 400 (not 500) for a malformed task id', async () => {
        const { cookie } = await createUserWithToken('johndoe@email.com')

        for (const badId of ['not-an-id', 'hello world!', '123']) {
            const response = await request(app)
                .patch(pathFor(badId))
                .set('Cookie', cookie)
                .send({ title: 'an updated title' })
            expect(response.status).toBe(400)
            expect(response.body.issues).toBeDefined()
        }
    })

    it('should return 404 for a task that does not exist', async () => {
        const { cookie } = await createUserWithToken('johndoe@email.com')

        const response = await request(app)
            .patch(pathFor(new Types.ObjectId().toString()))
            .set('Cookie', cookie)
            .send({ title: 'an updated title' })

        expect(response.status).toBe(404)
        expect(response.body.errors).toEqual({ task: 'task not found' })
    })

    it('should validate the body', async () => {
        const { user, cookie } = await createUserWithToken('johndoe@email.com')
        const task = await createTaskFor(user._id)

        const invalidBodies = [
            { title: 'abc' }, // too short
            { title: 'a'.repeat(101) }, // too long
            { start: '24:00' }, // invalid time
            { end: 'noon' }, // invalid time
            { start: '12:00', end: '10:00' }, // end before start
            { priority: 'urgent' }, // invalid priority
            { date: '2024-01-10' }, // not an ISO datetime
            { container: '' }, // empty container
        ]

        for (const body of invalidBodies) {
            const response = await request(app)
                .patch(pathFor(task._id.toString()))
                .set('Cookie', cookie)
                .send(body)
            expect(response.status).toBe(400)
            expect(response.body.issues).toBeDefined()
            expect(response.body.issues.length).toBeGreaterThanOrEqual(1)
        }

        const saved = await Task.findById(task._id)
        expect(saved?.title).toBe(validTaskBody.title)
        expect(saved?.priority).toBe(validTaskBody.priority)
    })
})
