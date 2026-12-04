import { password } from 'bun'
import { Types } from 'mongoose'
import User from '@/models/user'
import Task from '@/models/task'
import { generateJwtToken } from '@/lib/jsonWebToken'

export const TASKS_PATH = '/api/v1/tasks'

export const createUserWithToken = async (email: string) => {
    const hashPassword = await password.hash('password123AB!', {
        algorithm: 'argon2d',
    })
    const user = await new User({
        // `name` is unique on the User model, so derive it from the email:
        // tests that need two users would otherwise collide.
        name: `user ${email}`,
        email,
        password: hashPassword,
    }).save()
    const token = generateJwtToken({
        _id: user._id,
        name: user.name,
        email: user.email,
    })
    return { user, token, cookie: `access_token=${token}` }
}

export const validTaskBody = {
    title: 'a valid task title',
    start: '10:00',
    end: '12:00',
    priority: 'low' as const,
    date: '2024-01-10T00:00:00.000Z',
}

/** Inserts a task straight into the database, bypassing the API. */
export const createTaskFor = (
    userId: Types.ObjectId,
    overrides: Partial<{
        title: string
        start: string
        end: string
        priority: 'low' | 'medium' | 'high'
        date: Date
        container: string
    }> = {}
) =>
    Task.create({
        title: validTaskBody.title,
        start: validTaskBody.start,
        end: validTaskBody.end,
        priority: validTaskBody.priority,
        date: new Date(validTaskBody.date),
        userId,
        ...overrides,
    })

export const cleanupTasksAndUsers = async () => {
    await Task.deleteMany({})
    await User.deleteMany({})
}
