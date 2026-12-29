import { beforeEach, expect, test } from 'vitest'
import type { SessionRow } from '../shared/types.ts'
import type { Kind, StoredReport, StoredRow } from './host.ts'
import { applyChange, mergeReport, readRows, type Rows } from './merge.ts'
import { block, daily, model } from './testing.ts'

const saved = new Map<string, StoredReport>()
const load = (kind: Kind, context: string): StoredReport => saved.get(`${kind}|${context}`) ?? { rows: [], savedAt: null }
const history = {
  merge<K extends Kind>(kind: K, context: string, fresh: Rows[K][], live: boolean) {
    const before = load(kind, context)
    const change = mergeReport(kind, context, before, fresh, live)
    saved.set(`${kind}|${context}`, applyChange(before, change))
    return change
  },
  read: <K extends Kind>(kind: K, context: string, now?: number) => ({ rows: readRows(kind, load(kind, context), now) }),
}
beforeEach(() => { saved.clear() })
const D = '2026-01-02'
const NOW = Date.parse('2026-01-02T12:00:00Z')
const readDaily = (context = 'UTC') => history.read('daily', context).rows

test('a fresh row with as many or more tokens replaces the saved one', () => {
  history.merge('daily', 'UTC', [daily(D, 'claude', 10, 1)], true)
  history.merge('daily', 'UTC', [daily(D, 'claude', 10, 2)], true)
  expect(readDaily()).toEqual([daily(D, 'claude', 10, 2)])
  history.merge('daily', 'UTC', [daily(D, 'claude', 15, 3)], true)
  expect(readDaily()).toEqual([daily(D, 'claude', 15, 3)])
})

test('a smaller or missing fresh row keeps the saved one, marked, per agent', () => {
  history.merge('daily', 'UTC', [daily(D, 'claude', 10), daily(D, 'codex', 5), daily(D, 'amp', 3)], true)
  history.merge('daily', 'UTC', [daily(D, 'claude', 4), daily(D, 'amp', 3)], true)
  expect(readDaily()).toEqual([
    daily(D, 'amp', 3), { ...daily(D, 'claude', 10), fromHistory: true }, { ...daily(D, 'codex', 5), fromHistory: true },
  ])
  history.merge('daily', 'UTC', [daily(D, 'codex', 5)], true)
  expect(readDaily().find(r => r.agent === 'codex')!.fromHistory).toBe(false)
})

test('an offline price does not replace a live one for the same tokens', () => {
  history.merge('daily', 'UTC', [daily(D, 'claude', 10, 5)], true)
  history.merge('daily', 'UTC', [daily(D, 'claude', 10, 3)], false)
  expect(readDaily()).toEqual([daily(D, 'claude', 10, 5)])
  history.merge('daily', 'UTC', [daily(D, 'claude', 11, 3)], false)
  expect(readDaily()).toEqual([daily(D, 'claude', 11, 5)])
  history.merge('daily', 'UTC', [daily(D, 'claude', 11, 6)], true)
  expect(readDaily()).toEqual([daily(D, 'claude', 11, 6)])
})

test('a saved row without a price is replaced once a price exists', () => {
  history.merge('daily', 'UTC', [daily(D, 'claude', 10, 0)], true)
  history.merge('daily', 'UTC', [daily(D, 'claude', 10, 3)], false)
  expect(readDaily()).toEqual([daily(D, 'claude', 10, 3)])
})

test('contexts are separate and come back', () => {
  history.merge('daily', 'UTC', [daily(D, 'claude', 10)], true)
  history.merge('daily', 'Asia/Dhaka', [daily('2026-01-03', 'claude', 10)], true)
  expect(readDaily('Asia/Dhaka').map(r => r.date)).toEqual(['2026-01-03'])
  expect(readDaily()).toEqual([daily(D, 'claude', 10)])
})

test('project days are compared per project', () => {
  const day = (project: string, total: number) => ({ date: D, project, models: [model(total)], fromHistory: false })
  history.merge('projects', 'c', [day('a', 10), day('b', 5)], true)
  history.merge('projects', 'c', [day('a', 2), day('b', 6)], true)
  expect(history.read('projects', 'c').rows).toEqual([{ ...day('a', 10), fromHistory: true }, day('b', 6)])
})

test('a session keeps its saved project when the Claude report is missing', () => {
  const session = (total: number, project: string | null): SessionRow => ({
    id: 's', agent: 'claude', lastActivity: `${D}T00:00:00.000Z`, firstActivity: project && `${D}T00:00:00.000Z`, project,
    models: [model(total)], fromHistory: false,
  })
  history.merge('sessions', '', [session(10, 'shop')], true)
  history.merge('sessions', '', [session(12, null)], true)
  expect(history.read('sessions', '').rows).toEqual([session(12, 'shop')])
})

test('a session without a time is kept, and a time already known is not lost', () => {
  const s = (lastActivity: string | null): SessionRow => ({ id: 's', agent: 'gemini', lastActivity, firstActivity: null, project: null, models: [model(5)], fromHistory: false })
  history.merge('sessions', '', [s(null)], true)
  expect(history.read('sessions', '').rows).toEqual([s(null)])
  history.merge('sessions', '', [s('2026-01-02T03:04:05Z')], true)
  history.merge('sessions', '', [s(null)], true)
  expect(history.read('sessions', '').rows[0]!.lastActivity).toBe('2026-01-02T03:04:05Z')
})

test('an unreadable saved time counts as missing', () => {
  saved.set('sessions|', { savedAt: null, rows: [{ key: 'a|s', live: true, data: JSON.stringify({ id: 's', agent: 'a', lastActivity: 'unknown', firstActivity: null, project: null, models: [model(5)], fromHistory: false }) }] })
  expect(history.read('sessions', '').rows[0]!.lastActivity).toBe(null)
})

test('of overlapping blocks the one with more tokens stays', () => {
  const saved = block('2026-01-01T00:00:00.000Z', 10)
  history.merge('blocks', '5', [saved], true)
  history.merge('blocks', '5', [block('2026-01-01T02:00:00.000Z', 6), block('2026-01-01T09:00:00.000Z', 3)], true)
  expect(history.read('blocks', '5', NOW).rows).toEqual([{ ...saved, fromHistory: true }, block('2026-01-01T09:00:00.000Z', 3)])
  history.merge('blocks', '5', [block('2026-01-01T02:00:00.000Z', 20)], true)
  expect(history.read('blocks', '5', NOW).rows.map(b => [b.start.slice(11, 13), b.total, b.fromHistory]))
    .toEqual([['02', 20, false], ['09', 3, true]])
})

test('blocks that only touch are both kept', () => {
  history.merge('blocks', '5', [block('2026-01-01T00:00:00.000Z', 10)], true)
  history.merge('blocks', '5', [block('2026-01-01T05:00:00.000Z', 1)], true)
  expect(history.read('blocks', '5', NOW).rows).toHaveLength(2)
})

const shape = () => history.read('blocks', '5', NOW).rows.map(b => [b.start.slice(11, 13), b.total, b.active, b.fromHistory])

test('a larger saved block stays, and stays active, when the logs shrink', () => {
  history.merge('blocks', '5', [block('2026-01-02T08:00:00.000Z', 500, { active: true })], true)
  history.merge('blocks', '5', [block('2026-01-02T10:00:00.000Z', 50, { active: true })], true)
  expect(shape()).toEqual([['08', 500, true, true]])
})

test('a larger finished block stays over an active fresh one', () => {
  history.merge('blocks', '5', [block('2026-01-02T06:00:00.000Z', 500)], true)
  history.merge('blocks', '5', [block('2026-01-02T10:00:00.000Z', 50, { active: true })], true)
  expect(shape()).toEqual([['06', 500, false, true]])
})

test('overlapping blocks are compared as a group and never mixed', () => {
  history.merge('blocks', '5', [block('2026-01-01T03:00:00.000Z', 100)], true)
  history.merge('blocks', '5', [block('2026-01-01T00:00:00.000Z', 60), block('2026-01-01T05:00:00.000Z', 60)], true)
  expect(shape()).toEqual([['00', 60, false, false], ['05', 60, false, false]])
  history.merge('blocks', '5', [block('2026-01-01T03:00:00.000Z', 110)], true)
  expect(shape()).toEqual([['00', 60, false, true], ['05', 60, false, true]])
})

test('a fresh row without a price never replaces a priced one with the same tokens', () => {
  history.merge('daily', 'UTC', [daily(D, 'claude', 10, 3)], false)
  history.merge('daily', 'UTC', [daily(D, 'claude', 10, 0)], true)
  expect(readDaily()).toEqual([daily(D, 'claude', 10, 3)])
  history.merge('blocks', '5', [block('2026-01-01T00:00:00.000Z', 10)], false)
  history.merge('blocks', '5', [block('2026-01-01T00:00:00.000Z', 10, { cost: 0 })], true)
  expect(history.read('blocks', '5', NOW).rows[0]!.cost).toBe(1)
})

test.each(['{ broken', 'null', '{}', '{"date":"2026-01-02","agent":"claude","models":[null]}'])('skips and replaces an unreadable row: %s', data => {
  history.merge('daily', 'UTC', [daily(D, 'claude', 10), daily(D, 'codex', 5)], true)
  const damage = (row: StoredRow) => ({ ...row, data })
  saved.set('daily|UTC', { ...load('daily', 'UTC'), rows: load('daily', 'UTC').rows.map(row => row.key.endsWith('claude') ? damage(row) : row) })
  expect(readDaily()).toEqual([daily(D, 'codex', 5)])
  history.merge('daily', 'UTC', [daily(D, 'claude', 4)], true)
  expect(readDaily()).toEqual([daily(D, 'claude', 4), { ...daily(D, 'codex', 5), fromHistory: true }])
  saved.set('daily|UTC', { ...load('daily', 'UTC'), rows: load('daily', 'UTC').rows.map(damage) })
  history.merge('daily', 'UTC', [], true)
  expect(load('daily', 'UTC').rows).toEqual([])
})

test('more use without prices keeps the cost already worked out, until prices are back', () => {
  history.merge('daily', 'UTC', [daily(D, 'claude', 10, 5)], true)
  for (const total of [15, 15, 20]) {
    history.merge('daily', 'UTC', [daily(D, 'claude', total, 0)], false)
    expect(readDaily()[0]!.models[0]).toMatchObject({ total, cost: 5, priced: false })
  }
  history.merge('daily', 'UTC', [daily(D, 'claude', 20, 4)], true)
  expect(readDaily()[0]!.models[0]).toMatchObject({ total: 20, cost: 4, priced: true })

  const START = '2026-01-02T00:00:00.000Z'
  history.merge('blocks', '5', [block(START, 10, { cost: 5 })], true)
  history.merge('blocks', '5', [block(START, 15, { cost: 0 })], false)
  expect(history.read('blocks', '5', NOW).rows[0]).toMatchObject({ total: 15, cost: 5 })
})

test('an offline price does not replace a live one for the same block', () => {
  const start = '2026-01-01T00:00:00.000Z'
  history.merge('blocks', '5', [block(start, 10, { cost: 5 })], true)
  history.merge('blocks', '5', [block(start, 10, { cost: 3 })], false)
  expect(history.read('blocks', '5', NOW).rows).toEqual([block(start, 10, { cost: 5 })])
})

test('a saved block whose end has passed is not active', () => {
  const burn = { costPerHour: 1, tokensPerMinute: 1 }
  const projection = { remainingMinutes: 1, cost: 1, tokens: 1 }
  history.merge('blocks', '5', [block('2026-01-02T08:00:00.000Z', 5, { active: true, burn, projection })], true)
  expect(history.read('blocks', '5', NOW).rows[0]).toMatchObject({ active: true, burn, projection })
  expect(history.read('blocks', '5', NOW + 3_600_000).rows[0]).toMatchObject({ active: false, burn: null, projection: null })
})

test('writes only what changed, and always a new save time', () => {
  history.merge('daily', 'UTC', [daily(D, 'claude', 10), daily(D, 'codex', 5)], true)
  const before = load('daily', 'UTC').savedAt
  const change = history.merge('daily', 'UTC', [daily(D, 'claude', 12), daily(D, 'codex', 5)], true)
  expect(change).toMatchObject({ kind: 'daily', context: 'UTC', basedOn: before, remove: [] })
  expect(change.put.map(row => row.key)).toEqual([`${D}|claude`])
  expect(change.savedAt).not.toBe(before)
})
