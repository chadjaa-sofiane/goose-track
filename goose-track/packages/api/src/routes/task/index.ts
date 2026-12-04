import { Router } from 'express'
import passport from 'passport'
import validate from '@/middlewares/validate'
import { getTasks, getTasksSchema } from './controllers/getTasks'
import { createTask, createTaskSchema } from './controllers/createTask'
import { updateTask, updateTaskSchema } from './controllers/updateTask'
import { deleteTask, deleteTaskSchema } from './controllers/deleteTask'
import {
    addAttachment,
    addAttachmentSchema,
    checkTaskAcceptsAttachment,
    uploadAttachment,
} from './controllers/addAttachment'
import {
    attachmentParamsSchema,
    downloadAttachment,
} from './controllers/downloadAttachment'
import {
    deleteAttachment,
    deleteAttachmentSchema,
} from './controllers/deleteAttachment'

const taskRouter = Router()

taskRouter.get(
    '/',
    validate(getTasksSchema),
    passport.authenticate('jwt', { session: false }),
    getTasks
)

taskRouter.post(
    '/',
    validate(createTaskSchema),
    passport.authenticate('jwt', { session: false }),
    createTask
)

taskRouter.patch(
    '/:id',
    validate(updateTaskSchema),
    passport.authenticate('jwt', { session: false }),
    updateTask
)

taskRouter.delete(
    '/:id',
    validate(deleteTaskSchema),
    passport.authenticate('jwt', { session: false }),
    deleteTask
)

// ---- attachments -----------------------------------------------------------
// Auth and the ownership/limit check run *before* the multipart parser, so
// anonymous or not-allowed requests never make us buffer a file.
taskRouter.post(
    '/:id/attachments',
    passport.authenticate('jwt', { session: false }),
    validate(addAttachmentSchema),
    checkTaskAcceptsAttachment,
    uploadAttachment,
    addAttachment
)

taskRouter.get(
    '/:id/attachments/:attachmentId',
    passport.authenticate('jwt', { session: false }),
    validate(attachmentParamsSchema),
    downloadAttachment
)

taskRouter.delete(
    '/:id/attachments/:attachmentId',
    passport.authenticate('jwt', { session: false }),
    validate(deleteAttachmentSchema),
    deleteAttachment
)

export default taskRouter
