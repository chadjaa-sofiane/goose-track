import request from 'supertest'
import { it, describe, expect, beforeAll, afterEach, afterAll } from 'bun:test'
import { app, mongooseConnection } from '@/index'
import Task, { TASK_DESCRIPTION_MAX_LENGTH } from '@/models/task'
import {
    TASKS_PATH,
    cleanupTasksAndUsers,
    createTaskFor,
    createUserWithToken,
    validTaskBody,
} from './helpers'

const MULTILINE = 'Steps:\n1. draft the outline\n2. send it to Ana\n\nThanks!'

describe('task description', () => {
    beforeAll(async () => {
        await mongooseConnection.connect()
    })

    afterEach(cleanupTasksAndUsers)

    afterAll(async () => {
        await mongooseConnection.disconnect()
    })

    describe('POST /tasks', () => {
        it('stores the description, keeping inner line breaks', async () => {
            const { cookie } = await createUserWithToken('johndoe@email.com')

            const response = await request(app)
                .post(TASKS_PATH)
                .set('Cookie', cookie)
                .send({ ...validTaskBody, description: MULTILINE })

            expect(response.status).toBe(201)
            expect(response.body.data.description).toBe(MULTILINE)
            const saved = await Task.findById(response.body.data._id)
            expect(saved?.description).toBe(MULTILINE)
        })

        it('is optional and defaults to an empty string', async () => {
            const { cookie } = await createUserWithToken('johndoe@email.com')

            const response = await request(app)
                .post(TASKS_PATH)
                .set('Cookie', cookie)
                .send(validTaskBody)

            expect(response.status).toBe(201)
            expect(response.body.data.description).toBe('')
        })

        it('trims surrounding whitespace (whitespace only means none)', async () => {
            const { cookie } = await createUserWithToken('johndoe@email.com')

            const padded = await request(app)
                .post(TASKS_PATH)
                .set('Cookie', cookie)
                .send({ ...validTaskBody, description: '  \n  notes  \n ' })
            const blank = await request(app)
                .post(TASKS_PATH)
                .set('Cookie', cookie)
                .send({ ...validTaskBody, description: '   \n\t ' })

            expect(padded.body.data.description).toBe('notes')
            expect(blank.body.data.description).toBe('')
        })

        it(`accepts exactly ${TASK_DESCRIPTION_MAX_LENGTH} characters and rejects more`, async () => {
            const { cookie } = await createUserWithToken('johndoe@email.com')

            const atLimit = await request(app)
                .post(TASKS_PATH)
                .set('Cookie', cookie)
                .send({
                    ...validTaskBody,
                    description: 'a'.repeat(TASK_DESCRIPTION_MAX_LENGTH),
                })
            const overLimit = await request(app)
                .post(TASKS_PATH)
                .set('Cookie', cookie)
                .send({
                    ...validTaskBody,
                    description: 'a'.repeat(TASK_DESCRIPTION_MAX_LENGTH + 1),
                })

            expect(atLimit.status).toBe(201)
            expect(overLimit.status).toBe(400)
            expect(overLimit.body.issues[0].path).toEqual([
                'body',
                'description',
            ])
            expect(overLimit.body.issues[0].message).toMatch(
                /at most 2000 characters/
            )
            expect(await Task.countDocuments()).toBe(1)
        })

        it('rejects a description that is not a string', async () => {
            const { cookie } = await createUserWithToken('johndoe@email.com')

            const response = await request(app)
                .post(TASKS_PATH)
                .set('Cookie', cookie)
                .send({ ...validTaskBody, description: { $gt: '' } })

            expect(response.status).toBe(400)
            expect(await Task.countDocuments()).toBe(0)
        })
    })

    describe('PATCH /tasks/:id', () => {
        const patch = (id: string, cookie: string, body: object) =>
            request(app)
                .patch(`${TASKS_PATH}/${id}`)
                .set('Cookie', cookie)
                .send(body)

        it('sets and then clears the description', async () => {
            const { user, cookie } = await createUserWithToken(
                'johndoe@email.com'
            )
            const task = await createTaskFor(user._id)
            const id = task._id.toString()

            const set = await patch(id, cookie, { description: MULTILINE })
            expect(set.status).toBe(200)
            expect(set.body.data.description).toBe(MULTILINE)

            const cleared = await patch(id, cookie, { description: '' })
            expect(cleared.status).toBe(200)
            expect(cleared.body.data.description).toBe('')
            expect((await Task.findById(id))?.description).toBe('')
        })

        it('leaves the description alone when it is not sent', async () => {
            const { user, cookie } = await createUserWithToken(
                'johndoe@email.com'
            )
            const task = await createTaskFor(user._id)
            await Task.updateOne({ _id: task._id }, { description: MULTILINE })

            const response = await patch(task._id.toString(), cookie, {
                priority: 'high',
            })

            expect(response.status).toBe(200)
            expect(response.body.data.description).toBe(MULTILINE)
        })

        it('rejects a description that is too long and keeps the old one', async () => {
            const { user, cookie } = await createUserWithToken(
                'johndoe@email.com'
            )
            const task = await createTaskFor(user._id)
            await Task.updateOne({ _id: task._id }, { description: 'keep me' })

            const response = await patch(task._id.toString(), cookie, {
                description: 'a'.repeat(TASK_DESCRIPTION_MAX_LENGTH + 1),
            })

            expect(response.status).toBe(400)
            expect((await Task.findById(task._id))?.description).toBe('keep me')
        })

        it("cannot change another user's description", async () => {
            const { user: owner } = await createUserWithToken('owner@email.com')
            const { cookie: otherCookie } = await createUserWithToken(
                'other@email.com'
            )
            const task = await createTaskFor(owner._id)

            const response = await patch(task._id.toString(), otherCookie, {
                description: 'hijacked',
            })

            expect(response.status).toBe(404)
            expect((await Task.findById(task._id))?.description).toBe('')
        })
    })

    describe('GET /tasks', () => {
        it('returns the description, and "" for tasks saved before it existed', async () => {
            const { user, cookie } = await createUserWithToken(
                'johndoe@email.com'
            )
            await createTaskFor(user._id, { title: 'with a description' })
            await Task.updateOne(
                { title: 'with a description' },
                { description: MULTILINE }
            )
            // a document written before the field existed
            await Task.collection.insertOne({
                userId: user._id,
                title: 'legacy task',
                start: '08:00',
                end: '09:00',
                priority: 'low',
                date: new Date(validTaskBody.date),
                container: 'to do list',
            })

            const response = await request(app)
                .get(TASKS_PATH)
                .query({
                    start: '2024-01-01T00:00:00.000Z',
                    end: '2024-01-31T23:59:59.999Z',
                })
                .set('Cookie', cookie)

            expect(response.status).toBe(200)
            const byTitle = Object.fromEntries(
                response.body.data.map(
                    (task: { title: string; description: string }) => [
                        task.title,
                        task.description,
                    ]
                )
            )
            expect(byTitle).toEqual({
                'with a description': MULTILINE,
                'legacy task': '',
            })
        })
    })
})
