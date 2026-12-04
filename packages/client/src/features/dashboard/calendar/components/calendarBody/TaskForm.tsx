import React, { forwardRef, useEffect, useId, useState } from 'react'
import { Button } from '@/components/button'
import { Dialog, DialogContent } from '@/components/dialog'
import CloseIcon from '@/features/dashboard/assets/close.svg?react'
import { InputField } from '@/components/inputField'
import { TextAreaField } from '@/components/textAreaField'
import { TASK_DESCRIPTION_MAX_LENGTH } from '@/lib/taskDescription'
import { type UseFormReset, useForm } from 'react-hook-form'
import { cn } from '@/lib/utils'
import { useAppDispatch } from '@/hooks/reduxHooks'
import {
    Task,
    TaskFormReducerPayload,
    TasksDate,
    addTask,
    deleteTask,
    editTask,
    priorites,
    replaceTaskId,
} from '@/redux/calendarSlice'
import { zodResolver } from '@hookform/resolvers/zod'
import {
    TaskFormFields,
    taskFormSchema,
    uploadTask,
    updateTaskById,
    isPersistedTaskId,
    toTaskDateISO,
} from '@/api/calendarApi'
import PlusIcon from '@/assets/plus.svg?react'
import { useToast } from '@/components/toast/toastProvider'
import {
    AttachmentsField,
    useTaskAttachments,
} from '@/features/dashboard/calendar/components/attachments'

interface TaskFormProps {
    container: string
    date: TasksDate
    title: string
    /**
     * Saves the task. Returning `false` keeps the dialog open (e.g. the save
     * failed), so the user doesn't lose what they typed.
     */
    onSubmit: (
        inputs: TaskFormReducerPayload,
        reset: UseFormReset<TaskFormFields>
    ) => void | boolean | Promise<void | boolean>
    defaultFields?: TaskFormFields
    open: boolean
    setOpen: React.Dispatch<React.SetStateAction<boolean>>
    children?: React.ReactNode
    submitTitle: string
    /** Attachments UI, rendered in the right-hand column of the dialog. */
    attachmentsSlot?: React.ReactNode
    /**
     * Called when the dialog is closed without saving (cancel, ✕ or a click
     * on the backdrop), e.g. to drop files that were only queued.
     */
    onCancel?: () => void
}

const EMPTY_FIELDS: TaskFormFields = {
    title: '',
    description: '',
    start: '00:00',
    end: '23:59',
    priority: priorites[0],
}

const TaskForm = ({
    container,
    date,
    title,
    onSubmit,
    defaultFields,
    open,
    setOpen,
    children,
    submitTitle,
    attachmentsSlot,
    onCancel,
}: TaskFormProps) => {
    const [isSubmitting, setIsSubmitting] = useState(false)
    const {
        register,
        handleSubmit,
        formState: { errors, touchedFields },
        getValues,
        reset,
        setFocus,
        watch,
    } = useForm<TaskFormFields>({
        resolver: zodResolver(taskFormSchema),
        defaultValues: defaultFields || EMPTY_FIELDS,
    })
    // Counted like the server counts it (surrounding whitespace is dropped).
    const descriptionLength = (watch('description') ?? '').trim().length

    const addTaskHandler = async (data: TaskFormFields) => {
        const priority = getValues().priority
        setIsSubmitting(true)
        let result: void | boolean
        try {
            // Awaited so the dialog can show the save + upload progress, and
            // stays open when the parent reports a failure.
            result = await onSubmit(
                { container, date, ...data, priority },
                reset
            )
        } finally {
            setIsSubmitting(false)
        }
        if (result !== false) setOpen(false)
    }

    useEffect(() => {
        setFocus('title')
    }, [setFocus])

    /**
     * Every way of closing without saving (cancel, ✕, backdrop) discards what
     * was typed and any queued files, so the dialog opens clean next time.
     * Ignored while saving: the save and its uploads must be allowed to finish.
     */
    const closeWithoutSaving = () => {
        if (isSubmitting) return
        reset(defaultFields || EMPTY_FIELDS)
        onCancel?.()
        setOpen(false)
    }

    const hasAttachments = Boolean(attachmentsSlot)

    return (
        <>
            {children}
            <Dialog
                open={open}
                setOpen={(next) => {
                    if (!next) closeWithoutSaving()
                }}
            >
                <form onSubmit={handleSubmit(addTaskHandler)}>
                    <DialogContent
                        className={cn(
                            'relative max-w-[95vw] max-h-[90vh] overflow-y-auto px-7 py-8 flex flex-col gap-y-6',
                            hasAttachments ? 'w-[60rem]' : 'w-[24.75em]'
                        )}
                    >
                        <div className="flex items-start justify-between gap-x-4">
                            <div className="font-semibold first-letter:uppercase">
                                {title}
                            </div>
                            <button
                                type="button"
                                onClick={closeWithoutSaving}
                                disabled={isSubmitting}
                                aria-label="Close"
                                className="cursor-pointer origin-center duration-75 hover:scale-110 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                                <CloseIcon />
                            </button>
                        </div>
                        {/* Fields on the left, attachments on the right; stacked on small screens. */}
                        <div
                            className={cn('grid gap-8', {
                                'md:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]':
                                    hasAttachments,
                            })}
                        >
                            <div
                                className="flex min-w-0 flex-col gap-y-[1.125em]"
                                data-testid="task-form-fields"
                            >
                                <div>
                                    <InputField
                                        label="title"
                                        {...register('title')}
                                        status={
                                            errors['title']
                                                ? 'error'
                                                : touchedFields['title']
                                                ? 'done'
                                                : 'normal'
                                        }
                                        message={
                                            errors['title']
                                                ? errors['title']?.message
                                                : ''
                                        }
                                    />
                                </div>
                                <TextAreaField
                                    label="description (optional)"
                                    placeholder="Add details, links or notes…"
                                    rows={6}
                                    {...register('description')}
                                    maxLength={TASK_DESCRIPTION_MAX_LENGTH}
                                    length={descriptionLength}
                                    message={errors['description']?.message}
                                />
                                <div className="flex gap-x-3.5">
                                    <InputField
                                        type="time"
                                        label="start"
                                        {...register('start')}
                                        status={
                                            errors['start']
                                                ? 'error'
                                                : touchedFields['start']
                                                ? 'done'
                                                : 'normal'
                                        }
                                        message={
                                            errors['start']
                                                ? errors['start']?.message
                                                : ''
                                        }
                                        className="flex-1"
                                    />
                                    <InputField
                                        type="time"
                                        label="end"
                                        {...register('end')}
                                        status={
                                            errors['end']
                                                ? 'error'
                                                : touchedFields['end']
                                                ? 'done'
                                                : 'normal'
                                        }
                                        message={
                                            errors['end']
                                                ? errors['end']?.message
                                                : ''
                                        }
                                        className="flex-1"
                                    />
                                </div>
                                <div className="flex gap-x-4">
                                    <PriorityRadio
                                        {...register('priority')}
                                        label="low"
                                        value="low"
                                    />
                                    <PriorityRadio
                                        {...register('priority')}
                                        label="medium"
                                        value="medium"
                                    />
                                    <PriorityRadio
                                        {...register('priority')}
                                        label="high"
                                        value="high"
                                    />
                                </div>
                            </div>
                            {hasAttachments && (
                                <aside
                                    className="min-w-0 md:border-l md:border-accents-4 md:pl-8"
                                    data-testid="task-form-attachments"
                                >
                                    {attachmentsSlot}
                                </aside>
                            )}
                        </div>
                        <div className="flex justify-between gap-x-3.5 md:justify-end">
                            <Button
                                type="submit"
                                disabled={isSubmitting}
                                className="grid flex-1 place-items-center md:w-40 md:flex-none"
                            >
                                {isSubmitting ? 'Saving...' : submitTitle}
                            </Button>
                            <Button
                                type="button"
                                disabled={isSubmitting}
                                onClick={closeWithoutSaving}
                                className="grid flex-1 place-items-center border border-accents-4 bg-accents-5/40 text-text hover:bg-accents-4/70 md:w-40 md:flex-none"
                            >
                                cancel
                            </Button>
                        </div>
                    </DialogContent>
                </form>
            </Dialog>
        </>
    )
}

interface PriorityRadio extends React.ComponentPropsWithoutRef<'input'> {
    label: (typeof priorites)[number]
    name: string
    defaultChecked?: boolean
    value: (typeof priorites)[number]
}

export const PriorityRadio = forwardRef<HTMLInputElement, PriorityRadio>(
    ({ label, name, defaultChecked = false, value, ...rest }, ref) => {
        const id = useId()
        return (
            <label
                htmlFor={id}
                className="flex gap-x-2 items-center cursor-pointer"
            >
                <input
                    ref={ref}
                    type="radio"
                    name={name}
                    id={id}
                    defaultChecked={defaultChecked}
                    {...rest}
                    className="peer/priority"
                    value={value}
                    hidden
                />
                <div
                    className={cn(
                        'w-3 h-3 rounded-full priority:bg-red-400 border-2 ',
                        {
                            'border-priorities-low peer-checked/priority:bg-priorities-low':
                                label === 'low',
                            'border-priorities-medium peer-checked/priority:bg-priorities-medium':
                                label === 'medium',
                            'border-priorities-high peer-checked/priority:bg-priorities-high':
                                label === 'high',
                        }
                    )}
                />
                <div className="first-letter:uppercase font-semibold">
                    {label}
                </div>
            </label>
        )
    }
)

type AddTaskProps = Omit<
    TaskFormProps,
    | 'onSubmit'
    | 'open'
    | 'setOpen'
    | 'children'
    | 'defaultFields'
    | 'submitTitle'
> & {
    buttonClassName?: string
}

export const AddTask = ({ buttonClassName, ...props }: AddTaskProps) => {
    const [open, setOpen] = useState(false)
    const dispatch = useAppDispatch()
    const { pushToast } = useToast()
    // The task has no id until the server created it, so picked files are
    // queued and uploaded right after (still inside the open dialog).
    const attachments = useTaskAttachments({ date: props.date, taskId: null })

    const addTaskHundler: TaskFormProps['onSubmit'] = async (inputs, reset) => {
        const { container, date, ...data } = inputs
        const action = dispatch(addTask({ container, date, ...data }))
        const localTaskId = action.payload.id as string
        let createdTaskId: string | null = null
        try {
            const result = await uploadTask({
                ...data,
                date: toTaskDateISO(date),
                container: props.title,
            })
            if (result.success) {
                createdTaskId = result.data._id
                dispatch(
                    replaceTaskId({
                        date,
                        container,
                        fromId: localTaskId,
                        toId: createdTaskId,
                    })
                )
            } else {
                dispatch(deleteTask({ date, container, taskId: localTaskId }))
                pushToast('Task save failed. Changes were reverted.', 'error')
                // Keep the dialog (and the picked files) so nothing is lost.
                return false
            }
        } catch {
            dispatch(deleteTask({ date, container, taskId: localTaskId }))
            pushToast('Task save failed. Changes were reverted.', 'error')
            return false
        }

        // The task exists now: uploading the queued files cannot be retried by
        // submitting again (that would create a second task), so failures are
        // reported and the user can attach them again by editing the task.
        const { failed } = await attachments.uploadPending(createdTaskId)
        if (failed > 0) {
            pushToast(
                `The task was saved, but ${failed} ${
                    failed === 1 ? 'file' : 'files'
                } could not be uploaded. You can attach them again by editing the task.`,
                'error'
            )
        }

        reset()
        attachments.reset()
    }
    return (
        <TaskForm
            {...props}
            onSubmit={addTaskHundler}
            open={open}
            setOpen={setOpen}
            submitTitle="Add"
            attachmentsSlot={
                <AttachmentsField controller={attachments} taskId={null} />
            }
            // Queued files belong to the task being written: drop them too.
            onCancel={() => attachments.reset()}
        >
            <Button
                onClick={() => setOpen(true)}
                icons={{
                    start: <PlusIcon />,
                }}
                className={cn(
                    'w-full flex items-center justify-center gap-x-2',
                    buttonClassName
                )}
            >
                Add Task
            </Button>
        </TaskForm>
    )
}

type EditTaskProps = Omit<
    TaskFormProps,
    | 'onSubmit'
    | 'open'
    | 'setOpen'
    | 'children'
    | 'defaultFields'
    | 'submitTitle'
>

export const UseEditTask = ({ ...rest }: EditTaskProps) => {
    const [open, setOpen] = useState(false)
    const [currentTask, setcurrentTask] = useState<Task | null>(null)
    const dispatch = useAppDispatch()
    const { pushToast } = useToast()
    // Files can only be attached to a task the server knows about; a task that
    // is still being created (temporary id) has to be saved first.
    const persistedTaskId =
        currentTask && isPersistedTaskId(currentTask.id) ? currentTask.id : null
    const attachments = useTaskAttachments({
        date: rest.date,
        taskId: persistedTaskId,
    })
    const { reset: resetAttachments } = attachments

    // Start from what the task currently has whenever the dialog is opened.
    useEffect(() => {
        resetAttachments(currentTask?.attachments ?? [])
    }, [currentTask, resetAttachments])

    const handleEditTask: TaskFormProps['onSubmit'] = async (inputs) => {
        if (currentTask) {
            const { container, date, ...data } = inputs
            const previousTask = { ...currentTask }
            dispatch(
                editTask({ container, date, taskId: currentTask.id, ...data })
            )
            if (isPersistedTaskId(currentTask.id)) {
                try {
                    const result = await updateTaskById(currentTask.id, {
                        ...data,
                        container: rest.title,
                        date: toTaskDateISO(date),
                    })
                    if (!result.success) {
                        dispatch(
                            editTask({
                                container,
                                date,
                                taskId: currentTask.id,
                                title: previousTask.title,
                                description: previousTask.description,
                                start: previousTask.start,
                                end: previousTask.end,
                                priority: previousTask.priority,
                            })
                        )
                        pushToast(
                            'Task update failed. Changes were reverted.',
                            'error'
                        )
                        return false
                    }
                } catch {
                    dispatch(
                        editTask({
                            container,
                            date,
                            taskId: currentTask.id,
                            title: previousTask.title,
                            description: previousTask.description,
                            start: previousTask.start,
                            end: previousTask.end,
                            priority: previousTask.priority,
                        })
                    )
                    pushToast(
                        'Task update failed. Changes were reverted.',
                        'error'
                    )
                    return false
                }
            }
        }
    }

    const openEditTask = (updateTask: Task) => {
        setcurrentTask(updateTask)
        setOpen(true)
    }

    useEffect(() => {
        if (open === false) {
            setcurrentTask(null)
        }
    }, [open])

    return {
        /**
         * The dialog as an *element*, not a component: a component defined
         * during render gets a new identity on every render, which makes React
         * unmount and remount the dialog – losing the typed values and any
         * upload in progress whenever the store updates.
         */
        editTaskDialog: currentTask ? (
            <TaskForm
                {...rest}
                defaultFields={{
                    title: currentTask.title,
                    description: currentTask.description,
                    start: currentTask.start,
                    end: currentTask.end,
                    priority: currentTask.priority,
                }}
                open={open}
                setOpen={setOpen}
                onSubmit={handleEditTask}
                submitTitle="Edit"
                attachmentsSlot={
                    <AttachmentsField
                        controller={attachments}
                        taskId={persistedTaskId}
                        disabled={!persistedTaskId}
                        disabledHint="Save the task first, then attach files by editing it."
                    />
                }
            />
        ) : null,
        openEditTask,
    }
}

export default TaskForm
