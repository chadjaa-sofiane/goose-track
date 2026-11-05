import {
    it,
    describe,
    expect,
    afterAll,
    beforeAll,
    afterEach,
    beforeEach,
    vi,
} from 'vitest'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { act, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom'
import { setupWithStore } from '@/setupTests'
import { ToastProvider } from '@/components/toast/toastProvider'
import { setUserData } from '@/redux/userSlice'
import { MAX_IMAGE_SIZE_BYTES } from '@/lib/image'
import Profile from '../profile'

const API = 'http://localhost:3000/api/v1'

const baseUser = {
    _id: 'u1',
    name: 'Jane Goose',
    email: 'jane@goose.app',
    phone: '+1 555 123 4567',
    skype: 'jane.goose',
    birthday: '1990-05-17T00:00:00.000Z',
    avatarURL: null as string | null,
    createdAt: '',
    updatedAt: '',
}

const uploadedURL =
    'http://localhost:8333/goose-track-uploads/avatars/u1/new.png'

// Reading a multipart body inside an msw handler hangs under jsdom, so the
// handler only records the request and the payload is asserted through a spy
// on FormData.append.
const uploadSpy: { calls: { contentType: string | null }[] } = { calls: [] }

const server = setupServer(
    http.put(`${API}/user/avatar`, ({ request }) => {
        uploadSpy.calls.push({
            contentType: request.headers.get('content-type'),
        })
        return HttpResponse.json({
            errors: null,
            data: { ...baseUser, avatarURL: uploadedURL },
        })
    })
)

const renderProfile = () => {
    const utils = setupWithStore(
        <ToastProvider>
            <MemoryRouter>
                <Routes>
                    <Route
                        element={
                            <Outlet
                                context={{
                                    openNav: false,
                                    setOpenNav: () => {},
                                }}
                            />
                        }
                    >
                        <Route path="/" element={<Profile />} />
                    </Route>
                </Routes>
            </MemoryRouter>
        </ToastProvider>
    )
    act(() => {
        utils.store.dispatch(setUserData(baseUser))
    })
    return utils
}

const pngFile = (size = 16, name = 'me.png') =>
    new File([new Uint8Array(size)], name, { type: 'image/png' })

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

describe('Profile – form fields', () => {
    it('shows the stored user data when it arrives after mount (page refresh)', async () => {
        renderProfile() // dispatches the user *after* the first render

        expect(
            await screen.findByDisplayValue('Jane Goose')
        ).toBeInTheDocument()
        expect(screen.getByLabelText('user name')).toHaveValue('Jane Goose')
        expect(screen.getByLabelText('email')).toHaveValue('jane@goose.app')
        expect(screen.getByLabelText('phone')).toHaveValue('+1 555 123 4567')
        expect(screen.getByLabelText('skype')).toHaveValue('jane.goose')
        expect(screen.getByLabelText('birthday')).toHaveValue('1990-05-17')
    })

    it('uses correct labels and input types', () => {
        renderProfile()

        expect(screen.getByLabelText('email')).toHaveAttribute('type', 'email')
        expect(screen.getByLabelText('birthday')).toHaveAttribute(
            'type',
            'date'
        )
        expect(screen.getByLabelText('skype')).toHaveAttribute(
            'placeholder',
            'add a Skype username'
        )
        // exactly one field is labelled "name"-ish and it is the user name
        expect(screen.getAllByLabelText(/name/i)).toHaveLength(1)
    })

    it('enables saving only once a field really changed', async () => {
        const { user } = renderProfile()
        await screen.findByDisplayValue('Jane Goose')
        const save = screen.getByRole('button', { name: /save changes/i })

        // focusing / blurring without a change must not enable saving
        await user.click(screen.getByLabelText('phone'))
        await user.tab()
        expect(save).toBeDisabled()

        await user.type(screen.getByLabelText('skype'), '.dev')
        expect(screen.getByLabelText('skype')).toHaveValue('jane.goose.dev')
        expect(save).toBeEnabled()
    })

    it('keeps what the user already typed when the data arrives', async () => {
        const { user, store } = renderProfile()
        await screen.findByDisplayValue('Jane Goose')

        await user.clear(screen.getByLabelText('skype'))
        await user.type(screen.getByLabelText('skype'), 'typing')
        act(() => {
            store.dispatch(
                setUserData({ ...baseUser, phone: '+44 20 7946 0958' })
            )
        })

        expect(screen.getByLabelText('phone')).toHaveValue('+44 20 7946 0958')
        expect(screen.getByLabelText('skype')).toHaveValue('typing')
    })
})

describe('Profile – picture upload', () => {
    beforeAll(() => {
        // jsdom does not implement object URLs (keep the real URL class so
        // axios can still parse request URLs).
        URL.createObjectURL = vi.fn(() => 'blob:preview-url')
        URL.revokeObjectURL = vi.fn()
    })
    beforeEach(() => {
        uploadSpy.calls = []
    })
    afterAll(() => {
        vi.restoreAllMocks()
    })

    it('shows the current user name, a placeholder avatar and the upload rules', () => {
        renderProfile()
        // header + profile card
        expect(screen.getAllByText('Jane Goose')).toHaveLength(2)
        expect(screen.queryByAltText(/avatar/i)).not.toBeInTheDocument()
        expect(screen.getByTestId('avatar-hint')).toHaveTextContent(
            /JPEG, PNG, GIF or WebP, up to \d+ MB/
        )
        expect(
            screen.getByRole('button', { name: /save changes/i })
        ).toBeDisabled()
    })

    it('previews a picked image and enables saving', async () => {
        const { user } = renderProfile()

        await user.upload(screen.getByTestId('profile-image-input'), pngFile())

        const preview = await screen.findByAltText("Jane Goose's avatar")
        expect(preview).toHaveAttribute('src', 'blob:preview-url')
        expect(screen.getByTestId('avatar-hint')).toHaveTextContent(
            /click "save changes" to upload/i
        )
        expect(
            screen.getByRole('button', { name: /save changes/i })
        ).toBeEnabled()
        expect(uploadSpy.calls).toHaveLength(0) // nothing sent yet
    })

    it('rejects files that are not images without uploading', async () => {
        renderProfile()
        // bypass the input's `accept` filter to simulate a forced/odd pick
        const user = userEvent.setup({ applyAccept: false })

        await user.upload(
            screen.getByTestId('profile-image-input'),
            new File(['hello'], 'notes.txt', { type: 'text/plain' })
        )

        expect(await screen.findByRole('alert')).toHaveTextContent(
            /only jpeg, png, gif or webp/i
        )
        expect(screen.queryByAltText(/avatar/i)).not.toBeInTheDocument()
        expect(
            screen.getByRole('button', { name: /save changes/i })
        ).toBeDisabled()
        expect(uploadSpy.calls).toHaveLength(0)
    })

    it('rejects images above the size limit without uploading', async () => {
        const { user } = renderProfile()

        await user.upload(
            screen.getByTestId('profile-image-input'),
            pngFile(MAX_IMAGE_SIZE_BYTES + 1, 'huge.png')
        )

        expect(await screen.findByRole('alert')).toHaveTextContent(/too large/i)
        expect(
            screen.getByRole('button', { name: /save changes/i })
        ).toBeDisabled()
        expect(uploadSpy.calls).toHaveLength(0)
    })

    it('uploads the picked image on save and shows the stored avatar', async () => {
        const { user, store } = renderProfile()
        const appendSpy = vi.spyOn(FormData.prototype, 'append')
        const file = pngFile()

        await user.upload(screen.getByTestId('profile-image-input'), file)
        await user.click(screen.getByRole('button', { name: /save changes/i }))

        await waitFor(() => expect(uploadSpy.calls).toHaveLength(1))
        expect(uploadSpy.calls[0].contentType).toMatch(/^multipart\/form-data/)
        expect(appendSpy).toHaveBeenCalledWith('avatar', file, 'me.png')
        appendSpy.mockRestore()

        await waitFor(() =>
            expect(store.getState().user.data?.avatarURL).toBe(uploadedURL)
        )
        // both the profile card and the dashboard header show the new picture
        const avatars = screen.getAllByAltText("Jane Goose's avatar")
        expect(avatars).toHaveLength(2)
        avatars.forEach((img) =>
            expect(img).toHaveAttribute('src', uploadedURL)
        )
        expect(
            await screen.findByText(/profile updated successfully/i)
        ).toBeInTheDocument()
        expect(
            screen.getByRole('button', { name: /save changes/i })
        ).toBeDisabled()
    })

    it('shows the server error when the upload is rejected', async () => {
        server.use(
            http.put(`${API}/user/avatar`, () =>
                HttpResponse.json(
                    {
                        data: null,
                        errors: {
                            message:
                                'Image is too large. Maximum size is 5 MB.',
                        },
                    },
                    { status: 413 }
                )
            )
        )
        const { user, store } = renderProfile()

        await user.upload(screen.getByTestId('profile-image-input'), pngFile())
        await user.click(screen.getByRole('button', { name: /save changes/i }))

        expect(await screen.findByRole('alert')).toHaveTextContent(
            /image is too large/i
        )
        expect(store.getState().user.data?.avatarURL).toBeNull()
        // the pending picture is kept so the user can retry
        expect(
            screen.getByRole('button', { name: /save changes/i })
        ).toBeEnabled()
    })
})
