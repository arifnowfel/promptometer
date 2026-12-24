import { expect, test } from 'vitest'
import { compareRanges } from './compare.ts'
import { daily, usage } from './samples.ts'

const range = { from: '2026-12-03', to: '2026-12-04' }
const rows = [daily('2026-12-01', 'claude', usage('m', 100, 4)), daily('2026-12-04', 'claude', usage('m', 50, 5))]

test('compares with the previous equal range', () => {
  expect(compareRanges(rows, range, '2026-12-01')).toEqual({ change: 0.25, reason: null })
  expect(compareRanges(rows, range, '2026-12-01', 'tokens').change).toBe(-0.5)
})
test('gives a reason when it cannot compare', () => {
  for (const r of [
    compareRanges(rows, range, '2026-12-02'),
    compareRanges(rows, range, null),
    compareRanges(rows.slice(1), range, '2026-11-01'),
    compareRanges([...rows, daily('2026-12-02', 'claude', usage('x', 9, null))], range, '2026-11-01'),
  ]) {
    expect(r.change).toBeNull()
    expect(r.reason).toBeTruthy()
  }
})
test('unpriced usage does not block a token comparison', () => {
  expect(compareRanges([...rows, daily('2026-12-02', 'claude', usage('x', 100, null))], range, '2026-11-01', 'tokens').change).toBe(-0.75)
})
test('does not compare when an agent in view has no records for the whole earlier period', () => {
  const mixed = [daily('2026-06-01', 'codex', usage('m', 5, 1)), daily('2026-12-02', 'claude', usage('m', 10, 1)), daily('2026-12-04', 'claude', usage('m', 50, 5))]
  const r = compareRanges(mixed, range, '2026-06-01')
  expect(r.change).toBeNull()
  expect(r.reason).toMatch(/Claude.*Dec 2/)
  // an agent outside the range does not matter
  expect(compareRanges([...rows, daily('2026-12-02', 'codex', usage('m', 100, 4))], range, '2026-12-01').change).toBe(-0.375)
})
