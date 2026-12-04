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
} from './helpers'

const pathFor = (id: string) => `${TASKS_PATH}/${id}`

describe('deleteTask', () => {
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

        const response = await request(app).delete(
            pathFor(task._id.toString())
        )

        expect(response.status).toBe(401)
        expect(await Task.findById(task._id)).not.toBeNull()
    })

    it('should delete the task and return it', async () => {
        const { user, cookie } = await createUserWithToken('johndoe@email.com')
        const task = await createTaskFor(user._id, { title: 'delete me please' })
        const keep = await createTaskFor(user._id, { title: 'keep me please' })

        const response = await request(app)
            .delete(pathFor(task._id.toString()))
            .set('Cookie', cookie)

        expect(response.status).toBe(200)
        expect(response.body.success).toBe(true)
        expect(response.body.errors).toBeNull()
        expect(response.body.data).toMatchObject({
            _id: task._id.toString(),
            title: 'delete me please',
            userId: user._id.toString(),
        })

        expect(await Task.findById(task._id)).toBeNull()
        // other tasks of the same user are untouched
        expect(await Task.findById(keep._id)).not.toBeNull()
    })

    it("should not delete a task that belongs to another user", async () => {
        const { user: owner } = await createUserWithToken('owner@email.com')
        const { cookie: otherCookie } = await createUserWithToken(
            'other@email.com'
        )
        const task = await createTaskFor(owner._id)

        const response = await request(app)
            .delete(pathFor(task._id.toString()))
            .set('Cookie', otherCookie)

        expect(response.status).toBe(404)
        expect(response.body.success).toBe(false)
        expect(response.body.data).toBeNull()
        expect(response.body.errors).toEqual({ task: 'task not found' })

        expect(await Task.findById(task._id)).not.toBeNull()
    })

    it('should return 404 for a task that does not exist', async () => {
        const { cookie } = await createUserWithToken('johndoe@email.com')

        const response = await request(app)
            .delete(pathFor(new Types.ObjectId().toString()))
            .set('Cookie', cookie)

        expect(response.status).toBe(404)
        expect(response.body.errors).toEqual({ task: 'task not found' })
    })

    it('should return 400 (not 500) for a malformed task id', async () => {
        const { cookie } = await createUserWithToken('johndoe@email.com')

        const response = await request(app)
            .delete(pathFor('not-an-id'))
            .set('Cookie', cookie)

        expect(response.status).toBe(400)
        expect(response.body.issues).toBeDefined()
    })

    it('should return 404 when deleting the same task twice', async () => {
        const { user, cookie } = await createUserWithToken('johndoe@email.com')
        const task = await createTaskFor(user._id)

        const first = await request(app)
            .delete(pathFor(task._id.toString()))
            .set('Cookie', cookie)
        const second = await request(app)
            .delete(pathFor(task._id.toString()))
            .set('Cookie', cookie)

        expect(first.status).toBe(200)
        expect(second.status).toBe(404)
    })
})
