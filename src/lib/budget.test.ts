import { expect, test } from 'vitest'
import { monthForecast } from './budget.ts'
import { daily, usage } from './samples.ts'

const rows = [daily('2026-11-30', 'claude', usage('m', 1, 500)), daily('2026-12-02', 'claude', usage('m', 1, 40))]
const at = (d: string) => new Date(`2026-12-${d}T12:00:00Z`)

test('forecasts from day 3', () => {
  expect(monthForecast(rows, at('02'), 'UTC', null)).toMatchObject({ forecast: null, level: 'none', share: null })
  const f = monthForecast(rows, at('04'), 'UTC', null)
  expect(f.spent.cost).toBe(40)
  expect(f.forecast).toBe(310)
})
test('warns at 80% and 100%', () => {
  expect(monthForecast(rows, at('04'), 'UTC', 51).level).toBe('ok')
  expect(monthForecast(rows, at('04'), 'UTC', 50)).toMatchObject({ level: 'warn', share: 0.8 })
  expect(monthForecast(rows, at('04'), 'UTC', 40).level).toBe('over')
})
test('month follows the timezone, and leap February has 29 days', () => {
  expect(monthForecast(rows, new Date('2026-12-31T20:00:00Z'), 'Asia/Dhaka', null).spent.cost).toBe(0)
  const feb = [daily('2028-02-01', 'claude', usage('m', 1, 10))]
  expect(monthForecast(feb, new Date('2028-02-10T12:00:00Z'), 'UTC', null).forecast).toBe(29)
})
test('no forecast when nothing has a price', () => {
  const f = monthForecast([daily('2026-12-02', 'x', usage('m', 5, null))], at('10'), 'UTC', 50)
  expect(f.forecast).toBeNull()
  expect(f.spent.unpricedTokens).toBe(5)
  expect(monthForecast([], at('10'), 'UTC', null).forecast).toBe(0)
})
