import { useEffect, useMemo, useState } from 'react'
import { ProfileImageUploader } from '@/components/profileImageUploader'
import { DashboardPageLayout } from '../dashboardLayout'
import { InputField } from '@/components/inputField'
import { Button } from '@/components/button'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useAppDispatch, useAppSelector } from '@/hooks/reduxHooks'
import { updateUserDataAsync, uploadUserAvatarAsync } from '@/redux/userSlice'
import { mapServerErrorsToForm, removeFalsyFields } from '@/lib/utils'
import { MAX_IMAGE_SIZE_MB, validateImageFile } from '@/lib/image'
import { useToast } from '@/components/toast/toastProvider'
import {
    type UpdateUserDataResponse,
    type UpdateUserFields,
    type UploadAvatarResponse,
    type UserFields,
    updateUserSchema,
} from '@/api/userApi'

/** Maps the stored user to the form's (string-only) field values. */
const toFormValues = (user: UserFields | null): UpdateUserFields => ({
    name: user?.name ?? '',
    email: user?.email ?? '',
    phone: user?.phone ?? '',
    skype: user?.skype ?? '',
    birthday: user?.birthday
        ? new Date(user.birthday).toISOString().slice(0, 10)
        : '',
})

const Profile = () => {
    const fields = useAppSelector((select) => select.user.data)
    const dispatch = useAppDispatch()
    const { pushToast } = useToast()
    const formValues = useMemo(() => toFormValues(fields), [fields])
    const {
        register,
        handleSubmit,
        reset,
        formState: { errors, isDirty, isSubmitting },
        setError,
    } = useForm<UpdateUserFields>({
        resolver: zodResolver(updateUserSchema),
        mode: 'onSubmit',
        defaultValues: formValues,
    })

    // The user is fetched asynchronously (e.g. after a page refresh), so the
    // values known at mount time are usually empty. Re-seed the form whenever
    // the stored user changes (initial load, after a successful save) but keep
    // anything the user has already started typing.
    useEffect(() => {
        reset(formValues, { keepDirtyValues: true })
    }, [formValues, reset])

    // Picked-but-not-yet-saved profile picture + its local preview URL.
    const [pendingAvatar, setPendingAvatar] = useState<File | null>(null)
    const [previewUrl, setPreviewUrl] = useState<string | null>(null)
    const [avatarError, setAvatarError] = useState<string | null>(null)
    const [isUploadingAvatar, setIsUploadingAvatar] = useState(false)

    // Create/revoke the object URL alongside the pending file.
    useEffect(() => {
        if (!pendingAvatar) {
            setPreviewUrl(null)
            return
        }
        const url = URL.createObjectURL(pendingAvatar)
        setPreviewUrl(url)
        return () => URL.revokeObjectURL(url)
    }, [pendingAvatar])

    const handleFileSelect = (file: File | null) => {
        if (!file) return
        const error = validateImageFile(file)
        if (error) {
            setAvatarError(error)
            setPendingAvatar(null)
            pushToast(error, 'error')
            return
        }
        setAvatarError(null)
        setPendingAvatar(file)
    }

    const uploadPendingAvatar = async () => {
        if (!pendingAvatar) return true
        setIsUploadingAvatar(true)
        try {
            const result = await dispatch(uploadUserAvatarAsync(pendingAvatar))
            const payload = result.payload as UploadAvatarResponse | undefined
            if (!payload?.success) {
                const message =
                    payload?.errors?.message ?? 'Could not upload the image.'
                setAvatarError(message)
                pushToast(message, 'error')
                return false
            }
            setPendingAvatar(null)
            return true
        } finally {
            setIsUploadingAvatar(false)
        }
    }

    const onSubmit = async (data: UpdateUserFields) => {
        const avatarSaved = await uploadPendingAvatar()

        let fieldsSaved = true
        if (isDirty) {
            const result = await dispatch(
                updateUserDataAsync(removeFalsyFields(data))
            )
            const payload = result.payload as UpdateUserDataResponse
            if (payload?.errors)
                mapServerErrorsToForm(setError, payload?.errors)
            fieldsSaved = Boolean(payload?.success)
        }

        if (avatarSaved && fieldsSaved) {
            pushToast('Profile updated successfully.', 'success')
        }
    }

    // Only run the text-field validation when text fields actually changed;
    // a picture-only save must not be blocked by an untouched field.
    const handleFormSubmit = isDirty
        ? handleSubmit(onSubmit)
        : async (event: React.FormEvent<HTMLFormElement>) => {
              event.preventDefault()
              if (await uploadPendingAvatar()) {
                  pushToast('Profile updated successfully.', 'success')
              }
          }

    const hasChanges = isDirty || pendingAvatar !== null
    const isBusy = isSubmitting || isUploadingAvatar

    return (
        <DashboardPageLayout title="User Profile">
            <form
                onSubmit={handleFormSubmit}
                className="relative mt-24 flex flex-1 flex-col items-center gap-y-11 rounded-xl border border-accents-1/25 bg-accents-5/40 px-8 py-10 md:mt-0 lg:py-[3.75em]"
            >
                <div className="flex flex-col items-center gap-y-2 pt-20 md:pt-0">
                    <ProfileImageUploader
                        className="absolute md:relative top-0 left-1/2 -translate-x-1/2 -translate-y-1/4  md:translate-0 "
                        src={previewUrl ?? fields?.avatarURL ?? null}
                        alt={
                            fields?.name
                                ? `${fields.name}'s avatar`
                                : 'user avatar'
                        }
                        onFileSelect={handleFileSelect}
                        disabled={isBusy}
                        loading={isUploadingAvatar}
                    />
                    <div className="flex flex-col items-center">
                        <span className="text-lg font-bold">
                            {fields?.name ?? ''}
                        </span>
                        <span className="font-semibold text-text/65">User</span>
                    </div>
                    <p
                        data-testid="avatar-hint"
                        className={
                            avatarError
                                ? 'text-center text-sm text-error'
                                : 'text-center text-sm text-text/65'
                        }
                        role={avatarError ? 'alert' : undefined}
                    >
                        {avatarError ??
                            (pendingAvatar
                                ? 'New picture selected – click "save changes" to upload it.'
                                : `JPEG, PNG, GIF or WebP, up to ${MAX_IMAGE_SIZE_MB} MB.`)}
                    </p>
                </div>
                <div className="flex-1 w-full md:w-5/6 xl:w-3/4 flex flex-col gap-8">
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-[3.125em] gap-y-6">
                        <InputField
                            {...register('name')}
                            required={false}
                            status={errors['name'] && 'error'}
                            message={errors['name'] && errors['name']?.message}
                            label="user name"
                            autoComplete="name"
                            placeHolder="add your name"
                        />
                        <InputField
                            {...register('phone')}
                            status={errors['phone'] && 'error'}
                            message={errors['phone'] && errors['phone'].message}
                            label="phone"
                            inputMode="tel"
                            autoComplete="tel"
                            placeHolder="add a phone number"
                        />
                        <InputField
                            {...register('birthday')}
                            status={errors['birthday'] && 'error'}
                            message={
                                errors['birthday'] &&
                                errors['birthday']?.message
                            }
                            label="birthday"
                            type="date"
                            autoComplete="bday"
                        />
                        <InputField
                            {...register('skype')}
                            status={errors['skype'] && 'error'}
                            message={
                                errors['skype'] && errors['skype']?.message
                            }
                            label="skype"
                            placeHolder="add a Skype username"
                        />

                        <InputField
                            {...register('email')}
                            status={errors['email'] && 'error'}
                            message={
                                errors['email'] && errors['email']?.message
                            }
                            label="email"
                            type="email"
                            autoComplete="email"
                            placeHolder="add a valid email address"
                        />
                    </div>
                    <div className="mt-auto flex justify-center">
                        <Button
                            className="px-[5.25em] font-semibold"
                            disabled={!hasChanges || isBusy}
                        >
                            {isUploadingAvatar
                                ? 'uploading image…'
                                : 'save changes'}
                        </Button>
                    </div>
                </div>
            </form>
        </DashboardPageLayout>
    )
}
export default Profile
