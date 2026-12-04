// button.test.js
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import Button from './button'

describe('button', () => {
    it('renders button with text', () => {
        render(<Button>Click me</Button>)
        expect(screen.getByText('Click me')).toBeInTheDocument()
    })

    it('renders button with start icon', () => {
        const startIcon = <span data-testid="start-icon">👈</span>
        render(<Button icons={{ start: startIcon }}>Click me</Button>)
        expect(screen.getByTestId('start-icon')).toBeInTheDocument()
    })

    it('renders button with end icon', () => {
        const endIcon = <span data-testid="end-icon">👉</span>
        render(<Button icons={{ end: endIcon }}>Click me</Button>)
        expect(screen.getByTestId('end-icon')).toBeInTheDocument()
    })

    it('button is disabled when disabled prop is true', () => {
        render(<Button disabled={true}>Click me</Button>)
        expect(screen.getByRole('button')).toBeDisabled()
    })

    it('button is not disabled when disabled prop is false', () => {
        render(<Button disabled={false}>Click me</Button>)
        expect(screen.getByRole('button')).not.toBeDisabled()
    })

    it('button has additional class when className prop is provided', () => {
        render(<Button className="custom-class">Click me</Button>)
        expect(screen.getByRole('button')).toHaveClass('custom-class')
    })

    // Hover styling is pure CSS (Tailwind `hover:` variants), so these check
    // the classes that are applied rather than simulating a hover.
    it('button has hover styles when not disabled', () => {
        render(<Button>Click me</Button>)
        const button = screen.getByRole('button')
        expect(button).toHaveClass('hover:bg-accents-2')
        expect(button).toHaveClass('hover:-translate-y-0.5')
        expect(button).not.toHaveClass('cursor-not-allowed')
    })

    it('button does not have hover styles when disabled', () => {
        render(<Button disabled>Click me</Button>)
        const button = screen.getByRole('button')
        // checked one by one: a multi-class `not.toHaveClass` passes as soon
        // as any single class is missing
        expect(button).not.toHaveClass('hover:bg-accents-2')
        expect(button).not.toHaveClass('hover:-translate-y-0.5')
        expect(button).toHaveClass('cursor-not-allowed', 'opacity-50')
    })
})
