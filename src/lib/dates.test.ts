import { expect, test } from 'vitest'
import { addDays, dayCount, dayInZone, periodLabel, periodOf, previousRange, resolveRange } from './dates.ts'

test('day edges depend on the timezone', () => {
  expect(dayInZone('2026-12-25T23:30:00Z', 'UTC')).toBe('2026-12-25')
  expect(dayInZone('2026-12-25T23:30:00Z', 'Asia/Dhaka')).toBe('2026-12-26')
  expect(dayInZone(new Date('2026-12-25T03:00:00Z'), 'America/New_York')).toBe('2026-12-24')
  expect(dayInZone('2026-12-25T00:00:00Z', 'UTC')).toBe('2026-12-25')
})
test('a plain day never shifts', () => {
  expect(dayInZone('2026-12-25', 'America/Los_Angeles')).toBe('2026-12-25')
})
test('days around clock changes', () => {
  expect(dayInZone('2026-03-08T04:59:00Z', 'America/New_York')).toBe('2026-03-07')
  expect(dayInZone('2026-03-09T03:59:00Z', 'America/New_York')).toBe('2026-03-08')
  expect(dayInZone('2026-11-02T04:59:00Z', 'America/New_York')).toBe('2026-11-01')
  expect(addDays('2026-03-07', 2)).toBe('2026-03-09')
  expect(addDays('2026-11-02', -2)).toBe('2026-10-31')
})
test('adds days across leap February and year end', () => {
  expect(addDays('2028-02-28', 1)).toBe('2028-02-29')
  expect(addDays('2026-02-28', 1)).toBe('2026-03-01')
  expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
  expect(dayCount({ from: '2028-02-01', to: '2028-03-01' })).toBe(30)
})
test('resolves presets from now in the timezone', () => {
  const now = new Date('2026-12-31T20:00:00Z')
  const go = (p: Parameters<typeof resolveRange>[0], tz = 'UTC', first: string | null = '2026-10-02') => resolveRange(p, null, now, tz, first)
  expect(go('7d')).toEqual({ from: '2026-12-25', to: '2026-12-31' })
  expect(go('30d')).toEqual({ from: '2026-12-02', to: '2026-12-31' })
  expect(go('month')).toEqual({ from: '2026-12-01', to: '2026-12-31' })
  expect(go('month', 'Asia/Dhaka')).toEqual({ from: '2027-01-01', to: '2027-01-01' })
  expect(go('all')).toEqual({ from: '2026-10-02', to: '2026-12-31' })
  expect(go('all', 'UTC', null)).toEqual({ from: '2026-12-31', to: '2026-12-31' })
  expect(go('custom')).toEqual(go('30d'))
})
test('custom range may be given backwards', () => {
  expect(resolveRange('custom', { from: '2026-05-09', to: '2026-05-01' }, new Date('2026-06-01T00:00:00Z'), 'UTC', '2026-01-01'))
    .toEqual({ from: '2026-05-01', to: '2026-05-09' })
})
test('custom range is cut to the days that can hold data', () => {
  const go = (from: string, to: string) => resolveRange('custom', { from, to }, new Date('2026-06-10T12:00:00Z'), 'UTC', '2026-01-05')
  expect(go('0002-01-01', '9999-12-31')).toEqual({ from: '2026-01-05', to: '2026-06-10' })
  expect(go('1900-01-01', '1970-01-01')).toEqual({ from: '2026-01-04', to: '2026-01-04' })
  expect(go('9999-01-01', '9999-12-31')).toEqual({ from: '2026-06-11', to: '2026-06-11' })
  expect(go('2026-02-01', '2026-02-03')).toEqual({ from: '2026-02-01', to: '2026-02-03' })
})
test('previous range has equal length', () => {
  expect(previousRange({ from: '2026-03-01', to: '2026-03-07' })).toEqual({ from: '2026-02-22', to: '2026-02-28' })
})
test('periods and week starts', () => {
  // 2026-12-25 is a Friday
  expect(periodOf('2026-12-25', 'day', 'monday')).toBe('2026-12-25')
  expect(periodOf('2026-12-25', 'month', 'monday')).toBe('2026-12-01')
  expect(periodOf('2026-12-25', 'week', 'monday')).toBe('2026-12-21')
  expect(periodOf('2026-12-25', 'week', 'sunday')).toBe('2026-12-20')
  expect(periodOf('2026-12-25', 'week', 'saturday')).toBe('2026-12-19')
  expect(periodOf('2026-12-27', 'week', 'monday')).toBe('2026-12-21')
  expect(periodOf('2026-12-26', 'week', 'saturday')).toBe('2026-12-26')
  expect(periodOf('2027-01-01', 'week', 'monday')).toBe('2026-12-28')
})
test('period labels', () => {
  expect(periodLabel('2026-12-25', 'day')).toBe('Dec 25, 2026')
  expect(periodLabel('2026-12-01', 'month')).toBe('December 2026')
  expect(periodLabel('2026-12-21', 'week')).toBe('Dec 21 – 27, 2026')
  expect(periodLabel('2026-11-30', 'week')).toBe('Nov 30 – Dec 6, 2026')
  expect(periodLabel('2026-12-28', 'week')).toBe('Dec 28, 2026 – Jan 3, 2027')
})
