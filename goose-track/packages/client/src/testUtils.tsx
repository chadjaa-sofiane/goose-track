import { render, type RenderOptions } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Provider } from 'react-redux'
import { PropsWithChildren } from 'react'
import { createStore } from './redux/store'

/**
 * Render helpers for tests.
 *
 * Kept out of `setupTests.tsx` on purpose: setup files run before each test
 * file's `vi.mock(...)` calls, so anything they import (here: the store, and
 * through it every slice and API module) would be loaded *unmocked* and keep
 * the real implementations for the whole file.
 */
export const setup = (
    jsx: React.ReactElement,
    renderOptions?: RenderOptions
) => {
    return {
        user: userEvent.setup(),
        ...render(jsx, { ...renderOptions }),
    }
}

export const setupWithStore = (
    jsx: React.ReactElement,
    renderOptions?: RenderOptions
) => {
    const store = createStore()
    const Wrapper = ({ children }: PropsWithChildren) => {
        return <Provider store={store}>{children}</Provider>
    }
    return {
        user: userEvent.setup(),
        store,
        ...render(jsx, { wrapper: Wrapper, ...renderOptions }),
    }
}
