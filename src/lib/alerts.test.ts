import { expect, test } from 'vitest'
import { alertKey, alertText, dueAlert } from './alerts.ts'
import type { Totals } from './money.ts'

const key = alertKey('2026-12', 100)
const spent = (cost: number, unpricedTokens = 0): Totals =>
  ({ input: 0, output: 0, cacheCreate: 0, cacheRead: 0, tokens: 1000 + unpricedTokens, cost, unpricedTokens })

test('alerts once at each level', () => {
  expect(dueAlert(key, 'none', {})).toBeNull()
  expect(dueAlert(key, 'ok', {})).toBeNull()
  expect(dueAlert(key, 'warn', {})).toBe('warn')
  expect(dueAlert(key, 'warn', { [key]: 'warn' })).toBeNull()
  expect(dueAlert(key, 'over', { [key]: 'warn' })).toBe('over')
  expect(dueAlert(key, 'over', { [key]: 'over' })).toBeNull()
})

test('sends only "over" when both are due, and no late "warn" after it', () => {
  expect(dueAlert(key, 'over', {})).toBe('over')
  expect(dueAlert(key, 'warn', { [key]: 'over' })).toBeNull()
})

test('a new month or another budget can alert again, and going back does not repeat', () => {
  const sent = { [key]: 'over' as const }
  expect(dueAlert(alertKey('2027-01', 100), 'warn', sent)).toBe('warn')
  expect(dueAlert(alertKey('2026-12', 50), 'over', sent)).toBe('over')
  expect(dueAlert(key, 'over', { ...sent, [alertKey('2026-12', 50)]: 'over' })).toBeNull()
})

test('says how much is used, without rounding up to a limit', () => {
  expect(alertText('warn', spent(80), 100)).toEqual({
    title: '80% of your monthly budget is used', body: 'Estimated cost this month: $80.00 of your $100.00 budget.',
  })
  expect(alertText('warn', spent(99.8), 100).title).toBe('99% of your monthly budget is used')
  expect(alertText('over', spent(120), 100)).toEqual({
    title: 'Your monthly budget is used up', body: 'Estimated cost this month: $120.00 of your $100.00 budget.',
  })
})

test('says "at least" when some usage has no price', () => {
  expect(alertText('warn', spent(85, 10), 100)).toEqual({
    title: 'At least 85% of your monthly budget is used', body: 'Estimated cost this month: at least $85.00 of your $100.00 budget.',
  })
  expect(alertText('over', spent(120, 10), 100).body).toBe('Estimated cost this month: at least $120.00 of your $100.00 budget.')
})
