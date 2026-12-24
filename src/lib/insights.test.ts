import { expect, test } from 'vitest'
import type { DailyRow } from '../../shared/types.ts'
import { buildInsights, type InsightInput } from './insights.ts'
import { daily, usage } from './samples.ts'

const build = (rows: DailyRow[], extra: Partial<InsightInput> = {}) => buildInsights({
  daily: rows, range: { from: '2026-12-19', to: '2026-12-25' }, now: new Date('2026-12-25T12:00:00Z'),
  tz: 'UTC', weekStart: 'monday', budget: null, historySince: '2026-12-01', ...extra,
})
const rows = [
  daily('2026-11-30', 'claude', usage('m', 1, 1)), daily('2026-11-30', 'codex', usage('n', 1, 1)),
  daily('2026-12-14', 'claude', usage('m', 100, 10)),
  daily('2026-12-22', 'claude', usage('m', 100, 12)),
  daily('2026-12-23', 'codex', usage('n', 300, 3)),
]

test('says what stands out', () => {
  const text = build(rows)
  expect(text).toContain('Tuesday was your most expensive day this week, at $12.00.')
  expect(text).toContain('Your estimated cost was 50% higher than in the 7 days before.')
  expect(text).toContain('Claude Code made up 80% of your estimated cost.')
  expect(text).toContain('50% of your input tokens were read from cache.')
})
test('budget comes first', () => {
  expect(build(rows, { budget: 20 })[0]).toBe('You have passed your $20.00 budget for December, with an estimated $25.00 so far.')
  expect(build(rows, { budget: 30 })[0]).toBe('At this pace December will cost about $31.00, above your $30.00 budget.')
})
test('uses tokens, not cost, when some usage has no price', () => {
  const text = build([...rows, daily('2026-12-24', 'mystery', usage('x', 600, null))], { budget: 1000 })
  expect(text.length).toBeLessThanOrEqual(5)
  expect(text[0]).toBe('60% of your tokens have no known price, so the real cost is higher than shown.')
  expect(text).toContain('Thursday was your busiest day this week, with 600 tokens.')
  expect(text.join(' ')).not.toMatch(/expensive|spent|estimated cost/)
})
test('a past range names the date', () => {
  const text = build(rows, { range: { from: '2026-12-14', to: '2026-12-22' } })
  expect(text).toContain('Dec 22, 2026 was your most expensive day in this period, at $12.00.')
})
test('says nothing without usage', () => {
  expect(build([])).toEqual([])
})
