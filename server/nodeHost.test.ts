import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createDashboard } from '../core/dashboard.ts'
import { createNodeHost } from './nodeHost.ts'
import { FAKE, tempDir } from './testing.ts'

vi.setConfig({ testTimeout: 30_000 }) // tests start several processes, which is slow on a busy computer
let dir: string
let host: ReturnType<typeof createNodeHost>
const runs = () => readFileSync(join(dir, 'log'), 'utf8').trim().split('\n')
beforeEach(() => {
  dir = join(tempDir(), 'new')
  host = createNodeHost({ dataDir: dir })
  vi.stubEnv('AUD_CCUSAGE_BIN', FAKE)
  vi.stubEnv('FAKE_LOG', join(dir, 'log'))
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); host.close() })

test('settings: missing, saved, and set aside', async () => {
  expect(await host.readSettings()).toBe(null)
  await host.writeSettings('{ broken')
  expect(await host.readSettings()).toBe('{ broken')
  const kept = await host.setSettingsAside()
  expect(kept).toMatch(/^settings\.json\.damaged-\d+$/)
  expect(readFileSync(join(dir, kept), 'utf8')).toBe('{ broken')
  expect(await host.readSettings()).toBe(null)
  expect(readdirSync(dir).filter(name => name.endsWith('.tmp'))).toEqual([])
  mkdirSync(join(dir, 'settings.json'))
  await expect(host.readSettings()).rejects.toThrow()
})

test('runs ccusage for a full snapshot', async () => {
  const s = await createDashboard(host).refresh()
  expect(new Set(s.daily.map(r => r.agent)).size).toBe(5)
  expect(s.sessions.filter(r => r.agent === 'claude').every(r => r.project && r.firstActivity)).toBe(true)
  expect(s.projectDays.length).toBeGreaterThan(0)
  expect(s.blocks.filter(b => b.active)).toHaveLength(1)
  expect(s.meta).toMatchObject({ pricingFallback: false, historyError: null, ccusageVersion: '20.1.2' })
  expect(runs()).toHaveLength(4)
  expect(runs().every(run => / --config \S*ccusage-config-\w+\.json$/.test(run))).toBe(true)
})

test('a hanging live run leaves time for an offline one, about one limit in total', async () => {
  vi.stubEnv('FAKE_MODE', 'liveslow')
  const s = await createDashboard(host, { timeoutMs: 8000 }).refresh()
  expect(s.meta.reports.usage.ok).toBe(true)
  expect(s.meta.pricingFallback).toBe(true)
  vi.stubEnv('FAKE_MODE', 'slow')
  const started = Date.now()
  expect((await createDashboard(host, { timeoutMs: 1000 }).refresh()).meta.reports.usage.error).toMatch(/took too long/)
  expect(Date.now() - started).toBeLessThan(1900)
})

test('a locked history file delays a refresh by only a few seconds', async () => {
  const dashboard = createDashboard(host)
  await dashboard.refresh()
  const other = new (process.getBuiltinModule('node:sqlite').DatabaseSync)(join(dir, 'history.db'))
  other.exec('BEGIN EXCLUSIVE')
  try {
    vi.stubEnv('FAKE_MODE', 'single')
    const load = vi.spyOn(host, 'loadHistory')
    const s = await dashboard.refresh()
    expect(load).toHaveBeenCalledTimes(2) // each call waits for the lock
    expect(s.meta.historyError).toMatch(/could not be saved/)
    expect(s.daily.length).toBeGreaterThan(0)
    const started = Date.now()
    await dashboard.getSnapshot()
    expect(Date.now() - started).toBeLessThan(500)
  } finally {
    other.close()
  }
  expect((await dashboard.refresh()).meta.historyError).toBe(null)
})

test('a history file from the version before core/ still works', async () => {
  host.close()
  const db = new (process.getBuiltinModule('node:sqlite').DatabaseSync)(join(dir, 'history.db'))
  const row = { date: '2020-01-01', agent: 'claude', fromHistory: false, models: [{ model: 'm', input: 5, output: 0, cacheCreate: 0, cacheRead: 0, total: 5, cost: 1, priced: true }] }
  db.prepare('INSERT INTO rows VALUES (?, ?, ?, ?, ?)').run('daily', 'UTC', '2020-01-01|claude', 1, JSON.stringify(row))
  db.prepare('INSERT INTO saves VALUES (?, ?, ?)').run('daily', 'UTC', '2020-01-01T10:00:00.000Z')
  db.close()
  writeFileSync(join(dir, 'settings.json'), JSON.stringify({ timezone: 'UTC' }))
  host = createNodeHost({ dataDir: dir })
  const dashboard = createDashboard(host)
  expect((await dashboard.getSnapshot()).meta).toMatchObject({ updatedAt: '2020-01-01T10:00:00.000Z', historySince: '2020-01-01' })
  expect((await dashboard.refresh()).daily[0]).toEqual({ ...row, fromHistory: true })
})
