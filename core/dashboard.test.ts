import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { fakeReport, reportName } from '../test/fake-reports.mjs'
import { createDashboard, type Dashboard } from './dashboard.ts'
import type { RunResult } from './host.ts'
import { applyChange, mergeReport } from './merge.ts'
import { createMemoryHost, daily, model, type MemoryHost } from './testing.ts'

let mode: string
let fail: string | null
let host: MemoryHost
let dashboard: Dashboard

/** The same behaviour as test/fake-ccusage.mjs, without starting a program. */
const ccusage = (fixedMode?: string) => (args: string[]): RunResult => {
  const now = fixedMode ?? mode
  const offline = args.includes('--offline')
  if (now === 'missing') return { status: 'missing' }
  if (now === 'slow' || (now === 'liveslow' && !offline)) return { status: 'timeout' }
  if (now === 'error' || (now === 'liveerror' && !offline) || fail === reportName(args)) {
    return { status: 'done', code: 1, stdout: '', stderr: 'Error: could not read the sample logs' }
  }
  const stderr = now === 'nopricing' && !offline ? 'WARN  Failed to fetch LiteLLM pricing (io); using embedded pricing.' : ''
  return { status: 'done', code: 0, stdout: JSON.stringify(fakeReport(args, now)), stderr }
}
beforeEach(async () => {
  mode = 'normal'
  fail = null
  vi.spyOn(console, 'error').mockImplementation(() => {})
  host = createMemoryHost(ccusage())
  dashboard = createDashboard(host)
  await dashboard.putSettings({ timezone: 'Asia/Dhaka' })
})
afterEach(() => { vi.restoreAllMocks() })

test('builds a full snapshot', async () => {
  const s = await dashboard.refresh()
  expect(new Set(s.daily.map(r => r.agent)).size).toBe(5)
  expect(new Set(s.daily.map(r => r.date)).size).toBe(100)
  expect(new Set(s.projectDays.map(r => r.project)).size).toBe(3)
  expect(s.sessions.filter(r => r.agent === 'claude').every(r => r.project && r.firstActivity)).toBe(true)
  expect(s.sessions.filter(r => r.agent !== 'claude').every(r => r.project === null)).toBe(true)
  expect(s.blocks.filter(b => b.active)).toHaveLength(1)
  expect(s.blocks.every(b => b.costComplete)).toBe(true)
  expect(s.meta).toMatchObject({ timezone: 'Asia/Dhaka', pricingFallback: false, historyError: null, ccusageVersion: '1.2.3' })
  expect(s.meta.historySince).toBe(s.daily[0]!.date)
  expect(Object.values(s.meta.reports).every(r => r.ok && r.lastSuccess)).toBe(true)
  expect(s.meta.updatedAt).not.toBe(null)
})

test('passes the settings to ccusage', async () => {
  await dashboard.putSettings({ priceSource: 'offline', claudeCostMode: 'calculate', blockHours: 3 })
  await dashboard.refresh()
  const runs = host.runs.map(run => run.args.join(' '))
  expect(runs.every(run => run.endsWith(' --config config.json'))).toBe(true)
  expect(runs.map(run => run.replace(/ --config .*/, '')).sort()).toEqual([
    'blocks --json --mode calculate --session-length 3 --timezone Asia/Dhaka --offline',
    'claude daily --instances --json --mode calculate --timezone Asia/Dhaka --offline',
    'claude session --json --timezone Asia/Dhaka --offline',
    'daily --json --by-agent --sections daily,session --timezone Asia/Dhaka --offline',
  ])
})

test('concurrent refreshes share one run', async () => {
  await Promise.all([dashboard.refresh(), dashboard.refresh()])
  expect(host.runs).toHaveLength(4)
})

test('a refresh after a settings change does not reuse the older run', async () => {
  const first = dashboard.refresh()
  await dashboard.putSettings({ timezone: 'UTC' })
  const second = await dashboard.refresh()
  await first
  expect(second.meta.timezone).toBe('UTC')
  expect(second.daily.length).toBeGreaterThan(0)
  expect(host.runs).toHaveLength(8)
})

test('one failing report leaves the others working', async () => {
  fail = 'blocks'
  const s = await dashboard.refresh()
  expect(s.meta.reports.blocks).toMatchObject({ ok: false, lastSuccess: null })
  expect(s.meta.reports.blocks.error).toMatch(/could not read the sample logs/)
  expect(s.meta.reports.usage.ok).toBe(true)
  expect(s.daily.length).toBeGreaterThan(0)
})

test('keeps the last data when every report fails', async () => {
  const before = await dashboard.refresh()
  mode = 'error'
  const after = await dashboard.refresh()
  expect(after.daily).toEqual(before.daily)
  expect(after.meta.updatedAt).toBe(before.meta.updatedAt)
  expect(after.meta.reports.usage).toMatchObject({ ok: false, lastSuccess: before.meta.reports.usage.lastSuccess })
  expect(after.meta.pricingFallback).toBe(false)
})

test('reports a timeout', async () => {
  mode = 'slow'
  const s = await dashboard.refresh()
  expect(s.meta.reports.usage.error).toMatch(/took too long/)
})

test('notices that live prices could not be fetched', async () => {
  mode = 'nopricing'
  const s = await dashboard.refresh()
  expect(s.meta.pricingFallback).toBe(true)
  expect(s.daily.some(r => r.models.some(m => m.model === 'claude-opus-5-6' && !m.priced))).toBe(true)
  expect(s.blocks.every(b => !b.costComplete)).toBe(true)
})

test('offline prices by choice are not a fallback', async () => {
  await dashboard.putSettings({ priceSource: 'offline' })
  expect((await dashboard.refresh()).meta.pricingFallback).toBe(false)
})

test('retries offline when a live run fails', async () => {
  mode = 'liveerror'
  const s = await dashboard.refresh()
  expect(s.meta.pricingFallback).toBe(true)
  expect(s.meta.reports.usage.ok).toBe(true)
  expect(host.runs).toHaveLength(8)
})

test('a hanging live run leaves a quarter of the time for an offline one', async () => {
  mode = 'liveslow'
  const s = await dashboard.refresh()
  expect(s.meta.reports.usage.ok).toBe(true)
  expect(s.meta.pricingFallback).toBe(true)
  const limits = (flag: string) => host.runs.filter(run => run.args.includes(flag)).map(run => run.timeoutMs)
  expect(limits('--no-offline')).toEqual([45_000, 45_000, 45_000, 45_000])
  expect(limits('--offline').every(limit => limit > 0 && limit <= 60_000)).toBe(true)
  host.runs = []
  await dashboard.putSettings({ priceSource: 'offline' })
  await dashboard.refresh()
  expect(limits('--offline')).toEqual([60_000, 60_000, 60_000, 60_000])
})

test('does not retry when the program is missing', async () => {
  mode = 'missing'
  expect((await dashboard.refresh()).meta.reports.usage.error).toMatch(/could not be started/)
  expect(host.runs).toHaveLength(4)
})

test('live prices stay when a later run falls back', async () => {
  const live = await dashboard.refresh()
  mode = 'nopricing'
  const later = await dashboard.refresh()
  const past = (s: typeof live) => s.daily.filter(d => d.date < s.daily.at(-1)!.date)
  expect(past(later)).toEqual(past(live))
})

test('handles no data and a single agent', async () => {
  mode = 'empty'
  const empty = await dashboard.refresh()
  expect([empty.daily, empty.sessions, empty.projectDays, empty.blocks]).toEqual([[], [], [], []])
  expect(empty.meta).toMatchObject({ historySince: null, historyError: null })
  mode = 'single'
  const single = await dashboard.refresh()
  expect(new Set(single.daily.map(r => r.agent))).toEqual(new Set(['codex']))
  expect(single.blocks).toEqual([])
})

const locked = async () => { throw new Error('database is locked') }

test('shows fresh and saved data with a message when history cannot be written', async () => {
  const before = await dashboard.refresh()
  const { saveHistory } = host
  host.saveHistory = locked
  mode = 'single'
  const failed = await dashboard.refresh()
  expect(failed.daily.map(r => [r.date, r.agent])).toEqual(before.daily.map(r => [r.date, r.agent]))
  expect(failed.daily.find(r => r.agent === 'claude')!.fromHistory).toBe(true)
  expect(failed.meta.historyError).toMatch(/could not be saved/)
  expect((await dashboard.getSnapshot()).daily).toEqual(failed.daily)
  host.saveHistory = saveHistory
  expect((await dashboard.refresh()).meta.historyError).toBe(null)
})

test('keeps unsaved data on screen while history is locked, even when ccusage fails too', async () => {
  const { loadHistory, saveHistory } = host
  host.loadHistory = host.saveHistory = locked
  const first = await dashboard.refresh()
  expect(first.daily.length).toBeGreaterThan(0)
  expect(first.meta.historyError).toMatch(/could not be saved/)
  mode = 'error'
  expect((await dashboard.refresh()).daily).toEqual(first.daily)
  Object.assign(host, { loadHistory, saveHistory })
  expect((await dashboard.refresh()).daily).toEqual(first.daily)
  mode = 'normal'
  const saved = await dashboard.refresh()
  expect(saved.meta.historyError).toBe(null)
  expect(host.history.size).toBe(4)
})

test('keeps figures that could not be saved until their own report is saved', async () => {
  const { saveHistory } = host
  host.saveHistory = locked
  const first = await dashboard.refresh()
  host.saveHistory = saveHistory
  fail = 'usage'
  const later = await dashboard.refresh() // saves the other reports only
  expect(later.daily).toEqual(first.daily)
  expect(later.meta.historyError).toMatch(/could not be saved/)
})

test('saved figures come back once history is unlocked, even while their report keeps failing', async () => {
  const before = await dashboard.refresh()
  const { loadHistory, saveHistory } = host
  fail = 'usage'
  host.loadHistory = host.saveHistory = locked
  await dashboard.refresh()
  Object.assign(host, { loadHistory, saveHistory })
  const after = await dashboard.refresh()
  expect(after.daily).toEqual(before.daily)
  expect(after.meta.historyError).toBe(null)
})

test('does not warn about unsaved figures of another timezone', async () => {
  const { saveHistory } = host
  host.saveHistory = locked
  await dashboard.refresh()
  host.saveHistory = saveHistory
  await dashboard.putSettings({ timezone: 'Europe/London' })
  expect((await dashboard.refresh()).meta.historyError).toBe(null)
})

test('says so when saved history cannot be read', async () => {
  host.loadHistory = locked
  const s = await dashboard.getSnapshot()
  expect(s.daily).toEqual([])
  expect(s.meta.historyError).toMatch(/could not be read/)
})

test.each(['loadHistory', 'saveHistory'] as const)('tries once more when %s finds the file locked', async name => {
  const works = host[name]
  host[name] = (async () => { host[name] = works as never; return locked() }) as never
  const s = await dashboard.refresh()
  expect(s.meta.historyError).toBe(null)
  expect(host.history.size).toBe(4)
})

test('merges again when another copy saves in between', async () => {
  const day = daily('2020-01-01', 'claude', 5)
  const other = (total: number) => {
    const before = host.history.get('daily|Asia/Dhaka') ?? { rows: [], savedAt: null }
    host.history.set('daily|Asia/Dhaka', applyChange(before, mergeReport('daily', 'Asia/Dhaka', before, [{ ...day, models: [model(total)] }], true)))
  }
  const { saveHistory } = host
  let saves = 0
  host.saveHistory = async changes => {
    if (++saves <= 3) other(saves)
    return saveHistory(changes)
  }
  const s = await dashboard.refresh()
  expect(saves).toBe(4)
  expect(s.meta.historyError).toBe(null)
  expect(s.daily[0]).toEqual({ ...day, models: [model(3)], fromHistory: true })
  expect(new Set(s.daily.map(r => r.agent)).size).toBe(5)
  expect(host.runs).toHaveLength(4)
})

test('gives up after three more tries, and still shows the data', async () => {
  let saves = 0
  host.saveHistory = async () => { saves++; return 'changed' }
  const s = await dashboard.refresh()
  expect(saves).toBe(4)
  expect(s.meta.historyError).toMatch(/could not be saved/)
  expect(s.daily.length).toBeGreaterThan(0)
})

test('two copies refreshing at once lose nothing', async () => {
  const otherHost = createMemoryHost(ccusage('single'))
  otherHost.history = host.history
  const other = createDashboard(otherHost)
  await other.putSettings({ timezone: 'Asia/Dhaka' })
  const both = await Promise.all([dashboard.refresh(), other.refresh()])
  expect(both.map(s => s.meta.historyError)).toEqual([null, null])
  const agents = (await other.getSnapshot()).daily.map(r => r.agent)
  expect(new Set(agents).size).toBe(5)
})

test('clearing empties the snapshot', async () => {
  await dashboard.refresh()
  const s = await dashboard.deleteHistory()
  expect([s.daily, s.sessions, s.projectDays, s.blocks]).toEqual([[], [], [], []])
  expect(s.meta).toMatchObject({ historySince: null, updatedAt: null })
})

test('history deleted during a refresh does not come back', async () => {
  const old = daily('2020-01-01', 'claude', 5)
  const empty = { rows: [], savedAt: null }
  host.history.set('daily|Asia/Dhaka', applyChange(empty, mergeReport('daily', 'Asia/Dhaka', empty, [old], true)))
  const { saveHistory } = host
  for (const save of [saveHistory, locked]) {
    host.saveHistory = async changes => {
      host.saveHistory = save
      await dashboard.deleteHistory()
      return save(changes)
    }
    const s = await dashboard.refresh()
    expect(s.daily.length).toBeGreaterThan(0)
    expect(s.daily.some(r => r.date === old.date)).toBe(false)
  }
})

test('explains when history cannot be deleted', async () => {
  host.clearHistory = locked
  await expect(dashboard.deleteHistory()).rejects.toMatchObject({ kind: 'failed', message: expect.stringMatching(/could not be deleted/) })
})

test('uses the user\'s own prices, and shows notices from the host', async () => {
  const own = JSON.stringify({ defaults: { pricingOverrides: { m: { inputCostPerToken: 1 } } } })
  host.userConfigs = ['{ broken', own]
  host.historyNotice = async () => 'A new history was started.'
  expect((await dashboard.refresh()).meta.historyError).toBe('A new history was started.')
  expect(host.config).toBe(own)
})
