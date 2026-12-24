import { readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { mergeReport, readRows } from '../core/merge.ts'
import { block, daily } from '../core/testing.ts'
import type { DailyRow } from '../shared/types.ts'
import { openHistory, type History } from './history.ts'
import { tempDir } from './testing.ts'

let dir: string
let history: History
beforeEach(() => { dir = tempDir(); history = openHistory(join(dir, 'history.db')) })
afterEach(() => { history.close() })
const D = '2026-01-02'
const DAILY = { kind: 'daily', context: 'UTC' } as const
const load = (from: History) => from.load([DAILY])[0]!
const rows = (from: History) => readRows('daily', load(from))
const change = (from: History, fresh: DailyRow[]) => mergeReport('daily', 'UTC', load(from), fresh, true)
const merge = (into: History, fresh: DailyRow[]) => { expect(into.save([change(into, fresh)])).toBe('saved') }

test('survives reopening, remembers when it was saved, and clears', () => {
  expect(load(history).savedAt).toBe(null)
  merge(history, [daily(D, 'claude', 10)])
  history.close()
  history = openHistory(join(dir, 'history.db'))
  expect(rows(history)).toHaveLength(1)
  expect(Date.parse(load(history).savedAt!)).toBeGreaterThan(0)
  history.clear()
  expect(load(history)).toEqual({ rows: [], savedAt: null })
})

test('two connections can use one file', () => {
  const other = openHistory(join(dir, 'history.db'))
  merge(history, [daily(D, 'claude', 10)])
  merge(other, [daily(D, 'claude', 12)])
  merge(history, [daily(D, 'claude', 11)])
  expect(rows(other)).toEqual([{ ...daily(D, 'claude', 12), fromHistory: true }])
  other.close()
})

test('a damaged file is kept under a new name and a new history starts', () => {
  const file = join(dir, 'bad.db')
  writeFileSync(file, 'this is not a database, '.repeat(100))
  const fresh = openHistory(file)
  expect(fresh.notice).toMatch(/could not be read.*bad\.db\.damaged-/)
  merge(fresh, [daily(D, 'claude', 10)])
  expect(rows(fresh)).toHaveLength(1)
  const damaged = () => readdirSync(dir).filter(f => f.startsWith('bad.db.damaged-'))
  expect(damaged()).toHaveLength(1)
  fresh.clear()
  expect(damaged()).toHaveLength(0)
  expect(fresh.notice).toBe(null)
  fresh.close()
})

test('works in memory, with a notice, when the file cannot be opened', () => {
  const blocked = openHistory(join(dir, 'history.db', 'impossible', 'history.db'))
  expect(blocked.notice).toMatch(/could not be opened/)
  merge(blocked, [daily(D, 'claude', 10)])
  expect(rows(blocked)).toHaveLength(1)
  blocked.close()
})

test('uses the file again once it is no longer busy, and never claims to have deleted it before that', () => {
  const file = join(dir, 'history.db')
  merge(history, [daily(D, 'claude', 10)])
  const busy = new DatabaseSync(file)
  busy.exec('BEGIN EXCLUSIVE')
  const late = openHistory(file)
  expect(late.notice).toMatch(/could not be opened/)
  expect(() => late.clear()).toThrow()
  busy.exec('COMMIT')
  busy.close()
  expect(rows(late)).toHaveLength(1)
  expect(late.notice).toBe(null)
  late.clear()
  expect(rows(history)).toEqual([])
  late.close()
}, 20_000)

test('loads several reports in the order asked for, and removes rows', () => {
  merge(history, [daily(D, 'claude', 10)])
  const BLOCKS = { kind: 'blocks', context: '5' } as const
  const START = '2026-01-01T00:00:00.000Z'
  history.save([mergeReport('blocks', '5', history.load([BLOCKS])[0]!, [block(START, 10)], false)])
  const [blocks, none, days] = history.load([BLOCKS, { kind: 'sessions', context: '' }, DAILY])
  expect(blocks!.rows).toEqual([{ key: START, live: false, data: JSON.stringify(block(START, 10)) }])
  expect(none).toEqual({ rows: [], savedAt: null })
  expect(days!.rows).toHaveLength(1)
  history.save([mergeReport('blocks', '5', blocks!, [block('2026-01-01T01:00:00.000Z', 20)], true)])
  expect(history.load([BLOCKS])[0]!.rows.map(row => row.key)).toEqual(['2026-01-01T01:00:00.000Z'])
})

test('saves nothing when another copy has saved since loading', () => {
  const other = openHistory(join(dir, 'history.db'))
  const late = change(history, [daily(D, 'codex', 5)])
  merge(other, [daily(D, 'claude', 10)])
  const unrelated = mergeReport('sessions', '', { rows: [], savedAt: null }, [], true)
  expect(history.save([unrelated, late])).toBe('changed')
  expect(rows(history)).toEqual([daily(D, 'claude', 10)])
  expect(history.load([{ kind: 'sessions', context: '' }])[0]!.savedAt).toBe(null)
  other.close()
})
