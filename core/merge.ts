import type { BlockRow, DailyRow, ProjectDayRow, SessionRow } from '../shared/types.ts'
import type { Kind, ReportChange, StoredReport, StoredRow } from './host.ts'
import { isDay, isTime } from './normalise.ts'

/*
 * How history.db holds this. server/history.ts and src-tauri must agree, because both can have the file open at once.
 *
 *   CREATE TABLE IF NOT EXISTS rows (kind TEXT, context TEXT, key TEXT, live INTEGER NOT NULL, data TEXT NOT NULL,
 *     PRIMARY KEY (kind, context, key)) WITHOUT ROWID;
 *   CREATE TABLE IF NOT EXISTS saves (kind TEXT, context TEXT, at TEXT NOT NULL, PRIMARY KEY (kind, context)) WITHOUT ROWID;
 *
 * - live is 0 or 1. data is stored exactly as given: it is compared as text, and may be damaged JSON, which core/ handles.
 * - saves.at is savedAt, such as 2026-01-02T03:04:05.678Z; no row there means null. A save writes it even when no rows change.
 * - Loading reads rows and saves in one transaction; otherwise a save in between would go unnoticed and lose rows.
 *   The order of the rows does not matter.
 * - Saving uses BEGIN IMMEDIATE, compares every basedOn with saves.at, and only then writes. put replaces by primary key.
 * - Keep the default rollback journal (not WAL), with busy_timeout = 1000 and secure_delete = ON.
 * - context is '' for sessions, which is not NULL.
 */

export interface Rows { daily: DailyRow; sessions: SessionRow; projects: ProjectDayRow; blocks: BlockRow }
type Row = Rows[Kind]
/** live: priced with live prices */
interface Stored<R = Row> { row: R; live: boolean }

/** Compares a complete fresh report with the saved rows of the same context (timezone, cost mode...). */
export function mergeReport<K extends Kind>(kind: K, context: string, stored: StoredReport, fresh: Rows[K][], live: boolean): ReportChange {
  const saved = new Map<string, Stored>()
  for (const { key, live, data } of stored.rows) {
    const row = parseRow(kind, data)
    if (row) saved.set(key, { row, live })
  }
  const incoming = new Map<string, Stored>(fresh.map(row => [keyOf(row), { row, live }]))
  const merged = kind === 'blocks'
    ? mergeBlocks(saved as Map<string, Stored<BlockRow>>, incoming as Map<string, Stored<BlockRow>>)
    : mergeRows(saved, incoming)

  const before = new Map(stored.rows.map(row => [row.key, row]))
  const put: StoredRow[] = []
  for (const [key, next] of merged) {
    const data = JSON.stringify(next.row)
    const old = before.get(key)
    if (old?.live !== next.live || old.data !== data) put.push({ key, live: next.live, data })
  }
  let savedAt = new Date().toISOString()
  // It also shows other copies that something was saved, so it has to differ from the last one.
  if (savedAt === stored.savedAt) savedAt = new Date(Date.parse(savedAt) + 1).toISOString()
  return { kind, context, basedOn: stored.savedAt, savedAt, put, remove: [...before.keys()].filter(key => !merged.has(key)) }
}

/** What a host holds after saving the change. */
export function applyChange(stored: StoredReport, change: ReportChange): StoredReport {
  const rows = new Map(stored.rows.map(row => [row.key, row]))
  for (const key of change.remove) rows.delete(key)
  for (const row of change.put) rows.set(row.key, row)
  return { rows: [...rows.values()], savedAt: change.savedAt }
}

/** Readable rows, sorted by key, which starts with the date for daily rows, project days and blocks. */
export function readRows<K extends Kind>(kind: K, stored: StoredReport, now = Date.now()): Rows[K][] {
  return stored.rows.toSorted((a, b) => a.key < b.key ? -1 : 1).flatMap(({ data }) => {
    const row = parseRow(kind, data)
    if (!row) return []
    return ['active' in row && Date.parse(row.end) <= now ? { ...row, active: false, burn: null, projection: null } : row] as Rows[K][]
  })
}

function parseRow(kind: Kind, data: string): Row | null {
  try {
    const row = JSON.parse(data)
    const valid = kind === 'blocks'
      ? Number.isFinite(row.total) && Array.isArray(row.models) && Date.parse(row.start) < Date.parse(row.end)
      : Array.isArray(row.models) && row.models.every((m: { total: unknown }) => Number.isFinite(m.total)) && (kind === 'sessions' || isDay(row.date))
    if (!valid) return null
    // The page cannot draw an unreadable time, so treat it as missing.
    for (const field of ['lastActivity', 'firstActivity', 'actualEnd']) if (field in row && !isTime(row[field])) row[field] = null
    return row
  } catch {
    return null
  }
}

function keyOf(row: Row): string {
  if ('start' in row) return row.id
  if ('id' in row) return `${row.agent}|${row.id}`
  return `${row.date}|${'agent' in row ? row.agent : row.project}`
}

const tokens = (row: Row) => 'models' in row && 'total' in row ? row.total : (row as DailyRow).models.reduce((sum, m) => sum + m.total, 0)
const unpricedTokens = (row: Row) => 'total' in row ? (row.cost === 0 ? row.total : 0)
  : row.models.reduce((sum, m) => sum + (m.priced ? 0 : m.total), 0)
const sum = (list: Stored[], count: (row: Row) => number) => list.reduce((total, { row }) => total + count(row), 0)

/** More tokens win. With equal tokens, prices beat no prices, then live prices beat offline ones, then the fresh side wins. */
function savedWins(saved: Stored[], fresh: Stored[]): boolean {
  for (const [count, better] of [[tokens, 1], [unpricedTokens, -1]] as const) {
    const difference = (sum(saved, count) - sum(fresh, count)) * better
    if (difference !== 0) return difference > 0
  }
  return saved.length > 0 && saved.every(s => s.live) && !fresh.every(f => f.live)
}

/** Offline price lists miss newer models, so a cost worked out earlier for the same or less use is kept if it is higher. */
function keepCosts<R extends Row>(next: R, old: Row): R {
  if ('total' in next) return 'total' in old && next.total >= old.total && old.cost > next.cost ? { ...next, cost: old.cost } : next
  const before = new Map('total' in old ? [] : old.models.map(m => [m.model, m]))
  return { ...next, models: next.models.map(m => {
    const known = before.get(m.model)
    return known && m.total >= known.total && known.cost > m.cost ? { ...m, cost: known.cost } : m
  }) }
}

function mergeRows(saved: Map<string, Stored>, fresh: Map<string, Stored>): Map<string, Stored> {
  const merged = new Map(fresh)
  for (const [key, old] of saved) {
    const next = fresh.get(key)
    if (!next) {
      merged.set(key, { ...old, row: { ...old.row, fromHistory: true } })
      continue
    }
    const winner = savedWins([old], [next]) ? old : next
    const row = { ...(winner === next && !next.live ? keepCosts(next.row, old.row) : winner.row), fromHistory: tokens(winner.row) > tokens(next.row) }
    if ('lastActivity' in row) {
      // Only the Claude session report has these, and it can fail on its own.
      const sessions = [next.row, old.row] as SessionRow[]
      row.project ??= sessions.find(s => s.project)?.project ?? null
      row.lastActivity ??= sessions.find(s => s.lastActivity)?.lastActivity ?? null
      row.firstActivity ??= sessions.find(s => s.firstActivity)?.firstActivity ?? null
    }
    merged.set(key, { row, live: winner.live })
  }
  return merged
}

/**
 * Block start times can shift when logs are deleted, so blocks are matched by overlap instead of by ID.
 * Each group of overlapping blocks is taken whole from one side, so nothing is counted twice.
 */
function mergeBlocks(saved: Map<string, Stored<BlockRow>>, fresh: Map<string, Stored<BlockRow>>): Map<string, Stored<BlockRow>> {
  const all = [
    ...[...saved.values()].map(block => ({ block, isSaved: true })), ...[...fresh.values()].map(block => ({ block, isSaved: false })),
  ].sort((a, b) => Date.parse(a.block.row.start) - Date.parse(b.block.row.start))

  const groups: { end: number; saved: Stored<BlockRow>[]; fresh: Stored<BlockRow>[] }[] = []
  for (const { block, isSaved } of all) {
    let group = groups.at(-1)
    if (!group || Date.parse(block.row.start) >= group.end) groups.push(group = { end: 0, saved: [], fresh: [] })
    group.end = Math.max(group.end, Date.parse(block.row.end))
    group[isSaved ? 'saved' : 'fresh'].push(block)
  }
  return new Map(groups.flatMap(group => {
    const keepSaved = savedWins(group.saved, group.fresh)
    const fromHistory = keepSaved && sum(group.saved, tokens) > sum(group.fresh, tokens)
    return (keepSaved ? group.saved : group.fresh).map(({ row, live }) => {
      const old = !keepSaved && !live && group.saved.find(s => s.row.id === row.id)
      return [row.id, { row: { ...(old ? keepCosts(row, old.row) : row), fromHistory }, live }] as const
    })
  }))
}
