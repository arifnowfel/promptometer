import { expect, test } from 'vitest'
import { block, daily, projectDay, session } from './samples.ts'
import { expandToPeriods, filterBlocks, filterDaily, filterProjectDays, filterSessions } from './select.ts'

const range = { from: '2026-12-02', to: '2026-12-03' }

test('filters daily rows and project days, ends included', () => {
  const rows = ['01', '02', '03', '04'].map(d => daily(`2026-12-${d}`, d === '03' ? 'codex' : 'claude'))
  expect(filterDaily(rows, range, null).map(r => r.date)).toEqual(['2026-12-02', '2026-12-03'])
  expect(filterDaily(rows, range, 'codex').map(r => r.date)).toEqual(['2026-12-03'])
  expect(filterDaily([], range, null)).toEqual([])
  const days = ['01', '02', '03', '04'].map(d => projectDay(`2026-12-${d}`, 'demo'))
  expect(filterProjectDays(days, range)).toHaveLength(2)
})
test('sessions and blocks use the day in the timezone', () => {
  const at = '2026-12-01T19:00:00Z' // Dec 2 in Dhaka
  const rows = [session('s1', 'claude', at)]
  expect(filterSessions(rows, range, null, 'UTC')).toHaveLength(0)
  expect(filterSessions(rows, range, null, 'Asia/Dhaka')).toHaveLength(1)
  expect(filterSessions(rows, range, 'codex', 'Asia/Dhaka')).toHaveLength(0)
  expect(filterBlocks([block(at, 1)], range, 'UTC')).toHaveLength(0)
  expect(filterBlocks([block(at, 1)], range, 'Asia/Dhaka')).toHaveLength(1)
})
test('expands to whole periods', () => {
  expect(expandToPeriods(range, 'day', 'monday')).toEqual(range)
  expect(expandToPeriods(range, 'week', 'monday')).toEqual({ from: '2026-11-30', to: '2026-12-06' })
  expect(expandToPeriods(range, 'week', 'sunday')).toEqual({ from: '2026-11-29', to: '2026-12-05' })
  expect(expandToPeriods({ from: '2028-01-31', to: '2028-02-01' }, 'month', 'monday')).toEqual({ from: '2028-01-01', to: '2028-02-29' })
})
