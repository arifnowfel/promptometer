import { expect, test } from 'vitest'
import { normaliseBlocks, normaliseClaudeSessions, normaliseProjects, normaliseUsage } from './normalise.ts'

const m = (modelName: string, n: number, cost: number, extra = {}) =>
  ({ modelName, inputTokens: n, outputTokens: n, cacheCreationTokens: 0, cacheReadTokens: 0, cost, ...extra })
const row = (modelBreakdowns: object[], totalTokens: number) => ({
  modelBreakdowns, totalTokens, totalCost: 1, inputTokens: totalTokens, outputTokens: 0, cacheCreationTokens: 0, cacheReadTokens: 0,
})
const usage = (r: object) => ({ daily: [{ agent: 'all', period: '2026-01-02', agents: [{ agent: 'codex', ...r }] }], session: [] })
const models = (r: object) => normaliseUsage(usage(r)).daily[0]!.models

test('splits daily rows by agent and reads sessions', () => {
  const result = normaliseUsage({
    ...usage(row([m('a', 5, 1)], 10)),
    session: [{ agent: 'claude', period: 's1', metadata: { lastActivity: '2026-01-02T03:04:05.000Z' }, ...row([m('a', 5, 1)], 10) }],
  })
  expect(result.daily).toEqual([{
    date: '2026-01-02', agent: 'codex', fromHistory: false,
    models: [{ model: 'a', input: 5, output: 5, cacheCreate: 0, cacheRead: 0, total: 10, cost: 1, priced: true }],
  }])
  expect(result.sessions[0]).toMatchObject({ id: 's1', agent: 'claude', lastActivity: '2026-01-02T03:04:05.000Z', project: null, firstActivity: null })
})

test('joins a session that was used in two folders', () => {
  const part = (agent: string, lastActivity: string, ...m: [object[], number]) => ({ agent, period: 's1', metadata: { lastActivity }, ...row(...m) })
  const { sessions } = normaliseUsage({ daily: [], session: [
    part('claude', '2026-01-03', [m('a', 5, 1), m('b', 1, 0)], 12), part('claude', '2026-01-02', [m('a', 20, 3)], 40), part('codex', '2026-01-01', [m('a', 1, 1)], 2),
  ] })
  expect(sessions.map(s => [s.agent, s.lastActivity, s.models.map(x => [x.model, x.total, x.cost, x.priced])])).toEqual([
    ['claude', '2026-01-03', [['a', 50, 4, true], ['b', 2, 0, false]]], ['codex', '2026-01-01', [['a', 2, 1, true]]],
  ])
})

test('keeps everything when an agent gives its sessions no time', () => {
  const session = (agent: string, metadata?: object) => ({ agent, period: agent, ...(metadata && { metadata }), ...row([m('a', 5, 1)], 10) })
  const { daily, sessions } = normaliseUsage({ ...usage(row([m('a', 5, 1)], 10)), session: [
    session('gemini'), session('amp', { credits: 1 }), session('odd', { lastActivity: 'unknown' }), session('claude', { lastActivity: '2026-01-02T03:04:05Z' }),
  ] })
  expect(daily).toHaveLength(1)
  expect(sessions.map(s => s.lastActivity)).toEqual([null, null, null, '2026-01-02T03:04:05Z'])
})

test('marks missing prices, and tokens at zero cost, as unpriced', () => {
  expect(models(row([m('a', 5, 0, { missingPricing: true }), m('b', 5, 0), m('c', 0, 0), m('d', 5, 2)], 30)).map(x => x.priced))
    .toEqual([false, false, true, true])
})

test('model totals add up to the total ccusage reports', () => {
  const uneven = models(row([m('a', 5, 1), m('b', 10, 1)], 37))
  expect(uneven.map(x => x.total)).toEqual([12, 25])
  expect(models(row([m('a', 5, 1), m('b', 10, 1)], 20)).reduce((a, x) => a + x.total, 0)).toBe(20)
  expect(models(row([], 7))).toMatchObject([{ model: 'unknown', total: 7, input: 7 }])
})

test('reads Claude sessions and projects', () => {
  expect(normaliseClaudeSessions({ sessions: [{ sessionId: 's', firstActivity: '2026-01-02T03:04:05Z', projectPath: 'p' }, { sessionId: 't', projectPath: 'p' }] }))
    .toEqual([{ id: 's', firstActivity: '2026-01-02T03:04:05Z', project: 'p' }, { id: 't', firstActivity: null, project: 'p' }])
  expect(normaliseProjects({ projects: { '<b>': [{ date: '2026-01-02', project: '<b>', ...row([m('a', 5, 1)], 10) }] } }))
    .toMatchObject([{ date: '2026-01-02', project: '<b>', fromHistory: false }])
})

test('reads blocks and drops gaps', () => {
  const block = {
    id: 'b', startTime: '2026-01-02T00:00:00Z', endTime: '2026-01-02T05:00:00Z', actualEndTime: 'unreadable', isActive: true, isGap: false, models: ['m'], totalTokens: 10, costUSD: 2,
    tokenCounts: { inputTokens: 1, outputTokens: 2, cacheCreationInputTokens: 3, cacheReadInputTokens: 4 },
    burnRate: { costPerHour: 5, tokensPerMinute: 6 }, projection: { remainingMinutes: 7, totalCost: 8, totalTokens: 9 },
  }
  expect(normaliseBlocks({ blocks: [block, { isGap: true }] })).toEqual([{
    id: 'b', start: '2026-01-02T00:00:00Z', end: '2026-01-02T05:00:00Z', actualEnd: null, active: true, models: ['m'], input: 1, output: 2, cacheCreate: 3, cacheRead: 4,
    total: 10, cost: 2, costComplete: true, burn: { costPerHour: 5, tokensPerMinute: 6 },
    projection: { remainingMinutes: 7, cost: 8, tokens: 9 }, fromHistory: false,
  }])
})

test('accepts empty reports', () => {
  expect(normaliseUsage({ daily: [], session: [] })).toEqual({ daily: [], sessions: [] })
  expect(normaliseClaudeSessions({ sessions: [] })).toEqual([])
  expect(normaliseProjects({ projects: {} })).toEqual([])
  expect(normaliseProjects({ daily: [], totals: {} })).toEqual([]) // real answer without Claude logs
  expect(() => normaliseProjects({ daily: [{}] })).toThrow(/projects/)
  expect(normaliseBlocks({ blocks: [] })).toEqual([])
})

test('names the field when the shape is unexpected', () => {
  expect(() => normaliseUsage({ daily: 'x', session: [] })).toThrow(/unexpected format.*daily/)
  expect(() => normaliseUsage(null)).toThrow(/unexpected format/)
  expect(() => normaliseUsage(usage(row([{ ...m('a', 1, 1), cost: 'free' }], 2)))).toThrow(/cost/)
  expect(() => normaliseProjects({ projects: [] })).toThrow(/projects/)
  expect(() => normaliseClaudeSessions({})).toThrow(/sessions/)
  expect(() => normaliseBlocks({ blocks: [{ isGap: false }] })).toThrow(/unexpected format/)
})
