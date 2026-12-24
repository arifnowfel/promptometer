import { expect, test } from 'vitest'
import { groupByAgent, groupByModel, groupByPeriod, groupByProject, seriesBy, tokenFlow } from './group.ts'
import { daily, projectDay, usage } from './samples.ts'

const rows = [
  daily('2026-12-01', 'codex', usage('m1', 100, 1)),
  { ...daily('2026-12-01', 'claude', usage('m2', 100, 5), usage('m3', 50, null)), fromHistory: true },
  daily('2026-12-04', 'claude', usage('m2', 200, 3)),
]

test('groups by agent, model and project, largest first', () => {
  const agents = groupByAgent(rows)
  expect(agents.map(g => [g.key, g.totals.cost, g.totals.unpricedTokens, g.fromHistory]))
    .toEqual([['claude', 8, 50, true], ['codex', 1, 0, false]])
  expect(groupByModel(rows).map(g => [g.key, g.totals.tokens])).toEqual([['m2', 300], ['m1', 100], ['m3', 50]])
  expect(groupByProject([projectDay('2026-12-01', 'constructor', usage('m', 1, 1)), projectDay('2026-12-02', 'demo', usage('m', 1, 2))])
    .map(g => g.key)).toEqual(['demo', 'constructor'])
  expect(groupByAgent([])).toEqual([])
})
test('fills empty periods', () => {
  const days = groupByPeriod(rows, 'day', 'monday')
  expect(days.map(g => g.key)).toEqual(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'])
  expect(days.map(g => g.totals.tokens)).toEqual([250, 0, 0, 200])
  expect(days.map(g => g.fromHistory)).toEqual([true, false, false, false])
  expect(groupByPeriod([], 'day', 'monday')).toEqual([])
  expect(groupByPeriod([], 'month', 'monday', { from: '2026-01-31', to: '2026-03-01' }).map(g => g.key))
    .toEqual(['2026-01-01', '2026-02-01', '2026-03-01'])
  expect(groupByPeriod(rows, 'week', 'sunday', { from: '2026-12-01', to: '2026-12-08' }).map(g => g.key))
    .toEqual(['2026-11-29', '2026-12-06'])
})
test('series line up with periods', () => {
  const cost = seriesBy(rows, 'day', 'monday', 'model', 'cost')
  expect(cost.periods).toHaveLength(4)
  expect(cost.series).toEqual([
    { key: 'm2', values: [5, 0, 0, 3] }, { key: 'm1', values: [1, 0, 0, 0] }, { key: 'm3', values: [0, 0, 0, 0] },
  ])
  expect(seriesBy(rows, 'month', 'monday', 'agent', 'tokens').series)
    .toEqual([{ key: 'claude', values: [350] }, { key: 'codex', values: [100] }])
  expect(seriesBy([], 'day', 'monday', 'agent', 'cost')).toEqual({ periods: [], series: [] })
})
test('token flow links agent to model to type', () => {
  const flow = tokenFlow([daily('2026-12-01', 'claude', usage('claude', 100, 1)), daily('2026-12-02', 'claude', usage('claude', 100, 1))])
  expect(flow.nodes.map(n => n.id)).toEqual(['agent:claude', 'model:claude', 'type:input', 'type:output', 'type:cacheCreate', 'type:cacheRead'])
  expect(flow.links).toContainEqual({ source: 'agent:claude', target: 'model:claude', value: 200 })
  expect(flow.links).toContainEqual({ source: 'model:claude', target: 'type:cacheRead', value: 80 })
  expect(tokenFlow([])).toEqual({ nodes: [], links: [] })
})
test('token flow shows tokens outside the four types as other', () => {
  const m = { ...usage('m', 100, 1), total: 130 }
  expect(tokenFlow([daily('2026-12-01', 'codex', m)]).links).toContainEqual({ source: 'model:m', target: 'type:other', value: 30 })
})
