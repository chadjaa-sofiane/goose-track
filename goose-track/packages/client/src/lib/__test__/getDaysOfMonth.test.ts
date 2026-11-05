import { describe, it, expect } from 'vitest'
import { getDaysOfMonth } from '../utils'

describe('getDaysOfMonth', () => {
    it('should return an array of 35 elements for each month', () => {
        const year = 2023
        for (let month = 0; month <= 11; month++) {
            const daysOfMonth = getDaysOfMonth(year, month)
            expect(daysOfMonth.length).greaterThanOrEqual(35)
            expect(daysOfMonth.length).lessThanOrEqual(42)
        }
    })

    it('should pad the grid with the adjacent months, from Sunday to Saturday', () => {
        // January 2024 starts on a Monday and ends on a Wednesday
        const days = getDaysOfMonth(2024, 0)
        expect(days[0].format('YYYY-MM-DD')).toBe('2023-12-31')
        expect(days[days.length - 1].format('YYYY-MM-DD')).toBe('2024-02-03')
        expect(days.map((d) => d.day())).toEqual(
            days.map((_, index) => index % 7)
        )
        expect(new Set(days.map((d) => d.format('YYYY-MM-DD'))).size).toBe(
            days.length
        )
    })

    it('should handle February correctly', () => {
        const daysOfMonthLeap = getDaysOfMonth(2024, 1) // Leap year
        const daysOfMonthNonLeap = getDaysOfMonth(2023, 1) // Non-leap year

        expect(daysOfMonthLeap[20].endOf('month').date()).toBe(29)
        expect(daysOfMonthNonLeap[20].endOf('month').date()).toBe(28)
    })
})
