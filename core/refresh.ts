import type { ReportName, ReportStatus, Settings, Snapshot } from '../shared/types.ts'
import { usableConfig } from './config.ts'
import { ProgramMissingError, readReport, UserError } from './errors.ts'
import type { Host, Kind, ReportChange, StoredReport } from './host.ts'
import { applyChange, mergeReport, readRows, type Rows } from './merge.ts'
import { normaliseBlocks, normaliseClaudeSessions, normaliseProjects, normaliseUsage, type ClaudeSession } from './normalise.ts'
import type { SettingsStore } from './settings.ts'

export interface Refresher {
  refresh(): Promise<Snapshot>
  snapshot(): Promise<Snapshot>
  clear(): Promise<Snapshot>
}

const KINDS = ['daily', 'sessions', 'projects', 'blocks'] as const
const EMPTY: StoredReport = { rows: [], savedAt: null }
const SAVE_ATTEMPTS = 4

interface Report<T> { data: T | null; error: string | null; usedOffline: boolean }
interface LastRun {
  errors: Record<ReportName, string | null>
  pricingFallback: boolean
  claudeSessionsAt: string | null
}
const NOTHING_RUN: LastRun = {
  errors: { usage: null, claudeSessions: null, projects: null, blocks: null }, pricingFallback: false, claudeSessionsAt: null,
}

/** Everything that changes what ccusage returns, with the history context of each kind of row. */
function plan(settings: Settings) {
  // One spelling for each zone, so that Asia/Kolkata and Asia/Calcutta share their history
  const timezone = new Intl.DateTimeFormat('en', { timeZone: settings.timezone ?? undefined }).resolvedOptions().timeZone
  const { priceSource, claudeCostMode: mode, blockHours } = settings
  const contexts: Record<Kind, string> = {
    daily: timezone, sessions: '', projects: `${timezone}|${mode}`, blocks: `${blockHours}|${mode}`,
  }
  return { timezone, live: priceSource === 'live', mode, blockHours, contexts, key: JSON.stringify([timezone, priceSource, mode, blockHours]) }
}
type Plan = ReturnType<typeof plan>

export function createRefresher(host: Host, settings: SettingsStore, timeoutMs = 60_000): Refresher {
  const version = host.ccusageVersion().catch(() => null)
  let running: { key: string; promise: Promise<Snapshot> } | null = null
  let last = { key: '', ...NOTHING_RUN }
  // Holds the reports, by kind and context, while the history file cannot be written.
  const unsaved = new Map<string, StoredReport>()
  let timesCleared = 0
  const wantedBy = (p: Plan) => KINDS.map(kind => ({ kind, context: p.contexts[kind] }))
  const nameOf = (wanted: { kind: Kind; context: string }) => `${wanted.kind}|${wanted.context}`

  async function report<T>(config: string, live: boolean, timezone: string, args: string[], normalise: (json: unknown) => T): Promise<Report<T>> {
    const attempt = async (offline: boolean, limit: number): Promise<Report<T>> => {
      const { json, stderr } = readReport(await host.runCcusage(
        [...args, '--timezone', timezone, offline ? '--offline' : '--no-offline', '--config', config], limit))
      return { data: normalise(json), error: null, usedOffline: offline || stderr.includes('using embedded pricing') }
    }
    try {
      if (!live) return await attempt(true, timeoutMs)
      // A live run may hang while it fetches prices, so keep a quarter of the time for an offline one.
      const started = Date.now()
      return await attempt(false, Math.round(timeoutMs * 0.75)).catch(error => {
        if (error instanceof ProgramMissingError) throw error
        return attempt(true, Math.max(1, started + timeoutMs - Date.now()))
      })
    } catch (error) {
      return { data: null, error: error instanceof Error ? error.message : String(error), usedOffline: false }
    }
  }

  async function run(p: Plan): Promise<Snapshot> {
    const config = await host.writeConfig(usableConfig(await host.readUserConfigs()))
    const [usage, claudeSessions, projects, blocks] = await Promise.all([
      report(config, p.live, p.timezone, ['daily', '--json', '--by-agent', '--sections', 'daily,session'], normaliseUsage),
      report(config, p.live, p.timezone, ['claude', 'session', '--json'], normaliseClaudeSessions),
      report(config, p.live, p.timezone, ['claude', 'daily', '--instances', '--json', '--mode', p.mode], normaliseProjects),
      report(config, p.live, p.timezone, ['blocks', '--json', '--mode', p.mode, '--session-length', String(p.blockHours)], normaliseBlocks),
    ])
    const claude = new Map<string, ClaudeSession>()
    for (const s of claudeSessions.data ?? []) {
      const other = claude.get(s.id) // the same session in another folder
      claude.set(s.id, other?.firstActivity && (!s.firstActivity || other.firstActivity < s.firstActivity) ? { ...s, firstActivity: other.firstActivity } : s)
    }
    const sessions = usage.data?.sessions.map(row => {
      const extra = row.agent === 'claude' ? claude.get(row.id) : undefined
      return extra ? { ...row, firstActivity: extra.firstActivity, project: extra.project } : row
    })

    await save(p, (kind, stored) => {
      const merge = <K extends Kind>(kind: K, rows: Rows[K][] | undefined | null, usedOffline: boolean) =>
        rows ? mergeReport(kind, p.contexts[kind], stored, rows, !usedOffline) : null
      switch (kind) {
        case 'daily': return merge(kind, usage.data?.daily, usage.usedOffline)
        case 'sessions': return merge(kind, sessions, usage.usedOffline)
        case 'projects': return merge(kind, projects.data, projects.usedOffline)
        case 'blocks': return merge(kind, blocks.data, blocks.usedOffline)
      }
    })

    last = {
      key: p.key,
      errors: { usage: usage.error, claudeSessions: claudeSessions.error, projects: projects.error, blocks: blocks.error },
      pricingFallback: p.live && [usage, claudeSessions, projects, blocks].some(r => r.usedOffline),
      claudeSessionsAt: claudeSessions.data ? new Date().toISOString() : last.claudeSessionsAt,
    }
    return snapshot()
  }

  /** Merges with what is saved now, again if another copy saves in between. Keeps the result in memory if it cannot be saved. */
  async function save(p: Plan, merge: (kind: Kind, stored: StoredReport) => ReportChange | null) {
    const wanted = wantedBy(p)
    const clearedBefore = timesCleared
    let stored = wanted.map(() => EMPTY)
    let saving: ReportChange[] = []
    const saveOnce = async (): Promise<'saved' | 'changed' | 'nothing'> => {
      stored = await host.loadHistory(wanted)
      const changes = KINDS.map((kind, i) => merge(kind, stored[i]!)).filter(change => change !== null)
      saving = changes
      return changes.length === 0 ? 'nothing' : host.saveHistory(changes)
    }
    try {
      let failures = 0
      for (let attempt = 1; ; attempt++) {
        const result = await saveOnce().catch(error => {
          // On a busy disk another copy's save can outlast the host's short wait for the lock.
          if (++failures === 2) throw error
          return 'failed'
        })
        if (result === 'nothing') return
        if (result === 'saved') break
        if (attempt === SAVE_ATTEMPTS) throw new Error('other copies kept saving')
      }
      for (const change of saving) unsaved.delete(nameOf(change))
    } catch (error) {
      console.error('History could not be saved:', error)
      if (timesCleared !== clearedBefore) stored = wanted.map(() => EMPTY)
      wanted.forEach((report, i) => {
        const before = unsaved.get(nameOf(report)) ?? stored[i]!
        const change = merge(report.kind, before)
        // A report that failed has nothing to keep; its saved rows are still in the file.
        if (change) unsaved.set(nameOf(report), applyChange(before, change))
      })
    }
  }

  async function snapshot(): Promise<Snapshot> {
    const p = plan(await settings.get())
    const wanted = wantedBy(p)
    let stored: StoredReport[]
    let readError: string | null = null
    try {
      const missing = wanted.filter(report => !unsaved.has(nameOf(report)))
      const loaded = missing.length > 0 ? await host.loadHistory(missing) : []
      stored = wanted.map(report => unsaved.get(nameOf(report)) ?? loaded[missing.indexOf(report)] ?? EMPTY)
    } catch (error) {
      console.error('History could not be read:', error)
      readError = 'Your saved history could not be read. Close other copies of Promptometer and restart it.'
      stored = wanted.map(report => unsaved.get(nameOf(report)) ?? EMPTY)
    }
    const historyNotice = await host.historyNotice().catch(() => null)
    const ccusageVersion = await version

    const [daily, sessions, projects, blocks] = stored as [StoredReport, StoredReport, StoredReport, StoredReport]
    const days = readRows('daily', daily)
    const { errors, pricingFallback, claudeSessionsAt } = last.key === p.key ? last : NOTHING_RUN
    const status = (name: ReportName, lastSuccess: string | null): ReportStatus => ({ ok: errors[name] === null, error: errors[name], lastSuccess })
    const writeError = wanted.some(report => unsaved.has(nameOf(report))) && 'New usage could not be saved to your history. It is shown here, but will be lost if the logs are deleted. Close other copies of Promptometer and check for free disk space.'
    return {
      daily: days,
      sessions: readRows('sessions', sessions),
      projectDays: readRows('projects', projects),
      blocks: markIncompleteCosts(readRows('blocks', blocks), days, p.timezone),
      meta: {
        updatedAt: daily.savedAt,
        timezone: p.timezone,
        reports: {
          usage: status('usage', daily.savedAt), claudeSessions: status('claudeSessions', claudeSessionsAt),
          projects: status('projects', projects.savedAt), blocks: status('blocks', blocks.savedAt),
        },
        pricingFallback,
        historySince: days[0]?.date ?? null, // rows are sorted by date
        historyError: [historyNotice, settings.notice(), writeError, readError].filter(Boolean).join(' ') || null,
        ccusageVersion,
      },
    }
  }

  return {
    async refresh() {
      const p = plan(await settings.get())
      if (running?.key === p.key) return running.promise
      const earlier = running?.promise.catch(() => {}) ?? Promise.resolve()
      const mine = { key: p.key, promise: earlier.then(() => run(p)).finally(() => { if (running === mine) running = null }) }
      running = mine
      return mine.promise
    },
    snapshot,
    async clear() {
      try {
        await host.clearHistory()
      } catch (error) {
        console.error('History could not be deleted:', error)
        throw new UserError('Your history could not be deleted. Close other copies of Promptometer, then try again.')
      }
      timesCleared++
      unsaved.clear()
      last = { key: '', ...NOTHING_RUN }
      return snapshot()
    },
  }
}

/** The block report does not say when a price is missing, so look at Claude's daily rows for the same days. */
function markIncompleteCosts(blocks: Rows['blocks'][], daily: Rows['daily'][], timezone: string): Rows['blocks'][] {
  const format = new Intl.DateTimeFormat('sv-SE', { timeZone: timezone }) // YYYY-MM-DD
  const unpriced = daily.filter(row => row.agent === 'claude')
    .flatMap(row => row.models.filter(m => !m.priced).map(m => ({ date: row.date, model: m.model })))
  return blocks.map(block => {
    const from = format.format(new Date(block.start))
    const to = format.format(new Date(block.actualEnd ?? block.end))
    const missing = unpriced.some(u => u.date >= from && u.date <= to && block.models.includes(u.model))
    return { ...block, costComplete: !missing && !(block.total > 0 && block.cost === 0) }
  })
}
