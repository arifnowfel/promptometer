import type { BlockRow, DailyRow, ModelUsage, ProjectDayRow, SessionRow } from '../shared/types.ts'

type Json = Record<string, unknown>
export interface ClaudeSession { id: string; firstActivity: string | null; project: string }

function wrong(field: string): never {
  throw new Error(`ccusage returned data in an unexpected format (${field}). Reinstall Promptometer to get a matching ccusage version.`)
}
function object(value: unknown, field: string): Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Json : wrong(field)
}
function list(parent: Json, field: string): Json[] {
  const value = parent[field]
  return Array.isArray(value) ? value.map(item => object(item, field)) : wrong(field)
}
function text(parent: Json, field: string): string {
  const value = parent[field]
  return typeof value === 'string' ? value : wrong(field)
}
function number(parent: Json, field: string): number {
  const value = parent[field]
  return typeof value === 'number' ? value : wrong(field)
}
function day(parent: Json, field: string): string {
  const value = text(parent, field)
  return isDay(value) ? value : wrong(field)
}
function time(parent: Json, field: string): string {
  return timeOrNull(parent[field]) ?? wrong(field)
}
/** A missing or unreadable time must not cost the whole report. */
function timeOrNull(value: unknown): string | null {
  return isTime(value) ? value : null
}
export const isTime = (value: unknown): value is string => typeof value === 'string' && !Number.isNaN(Date.parse(value))
export const isDay = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) && isTime(value)

function modelUsage(m: Json, model: string, cost: number): ModelUsage {
  const input = number(m, 'inputTokens')
  const output = number(m, 'outputTokens')
  const cacheCreate = number(m, 'cacheCreationTokens')
  const cacheRead = number(m, 'cacheReadTokens')
  const total = input + output + cacheCreate + cacheRead
  return { model, input, output, cacheCreate, cacheRead, total, cost, priced: m.missingPricing !== true && !(total > 0 && cost === 0) }
}

function models(row: Json): ModelUsage[] {
  const rowTotal = number(row, 'totalTokens')
  const result = list(row, 'modelBreakdowns').map(m => modelUsage(m, text(m, 'modelName'), number(m, 'cost')))
  if (result.length === 0 && rowTotal > 0) result.push(modelUsage(row, 'unknown', number(row, 'totalCost')))

  // Some agents (Antigravity) count tokens in the row total that no model field shows.
  // Share the difference between the models by output, so that totals match ccusage.
  let rest = rowTotal - result.reduce((sum, m) => sum + m.total, 0)
  const by = rest < 0 ? 'total' : 'output'
  const weights = result.map(m => m[by] || 1)
  let weightLeft = weights.reduce((sum, w) => sum + w, 0)
  result.forEach((m, i) => {
    const share = Math.round(rest * weights[i]! / weightLeft)
    weightLeft -= weights[i]!
    rest -= share
    m.total += share
  })
  return result
}

export function normaliseUsage(json: unknown): { daily: DailyRow[]; sessions: SessionRow[] } {
  const report = object(json, 'usage report')
  return {
    daily: list(report, 'daily').flatMap(entry => list(entry, 'agents').map(row => ({
      date: day(entry, 'period'), agent: text(row, 'agent'), models: models(row), fromHistory: false,
    }))),
    sessions: joinSessions(list(report, 'session').map(row => ({
      id: text(row, 'period'), agent: text(row, 'agent'),
      lastActivity: timeOrNull((row.metadata as Json | undefined)?.lastActivity), // Gemini, Amp, Droid, Kimi and Goose have none
      firstActivity: null, project: null, models: models(row), fromHistory: false,
    }))),
  }
}

/** A session continued in another folder comes as one row for each folder. */
function joinSessions(rows: SessionRow[]): SessionRow[] {
  const joined = new Map<string, SessionRow>()
  for (const row of rows) {
    const key = `${row.agent}|${row.id}`
    const other = joined.get(key)
    if (!other) {
      joined.set(key, row)
      continue
    }
    if (row.lastActivity && row.lastActivity > (other.lastActivity ?? '')) other.lastActivity = row.lastActivity
    for (const m of row.models) {
      const same = other.models.find(o => o.model === m.model)
      if (!same) {
        other.models.push(m)
        continue
      }
      for (const field of ['input', 'output', 'cacheCreate', 'cacheRead', 'total', 'cost'] as const) same[field] += m[field]
      same.priced &&= m.priced
    }
  }
  return [...joined.values()]
}

export function normaliseClaudeSessions(json: unknown): ClaudeSession[] {
  return list(object(json, 'session report'), 'sessions').map(row => ({
    id: text(row, 'sessionId'), firstActivity: timeOrNull(row.firstActivity), project: text(row, 'projectPath'),
  }))
}

export function normaliseProjects(json: unknown): ProjectDayRow[] {
  const report = object(json, 'project report')
  // With no Claude logs at all, ccusage leaves out projects and sends an empty daily list.
  if (report.projects === undefined && Array.isArray(report.daily) && report.daily.length === 0) return []
  const projects = object(report.projects, 'projects')
  return Object.keys(projects).flatMap(project => list(projects, project).map(row => ({
    date: day(row, 'date'), project, models: models(row), fromHistory: false,
  })))
}

export function normaliseBlocks(json: unknown): BlockRow[] {
  return list(object(json, 'block report'), 'blocks').filter(b => b.isGap !== true).map(b => {
    const tokens = object(b.tokenCounts, 'tokenCounts')
    const burn = b.burnRate ? object(b.burnRate, 'burnRate') : null
    const projection = b.projection ? object(b.projection, 'projection') : null
    return {
      id: text(b, 'id'), start: time(b, 'startTime'), end: time(b, 'endTime'),
      actualEnd: timeOrNull(b.actualEndTime),
      active: b.isActive === true, models: Array.isArray(b.models) ? b.models.map(String) : wrong('models'),
      input: number(tokens, 'inputTokens'), output: number(tokens, 'outputTokens'),
      cacheCreate: number(tokens, 'cacheCreationInputTokens'), cacheRead: number(tokens, 'cacheReadInputTokens'),
      total: number(b, 'totalTokens'), cost: number(b, 'costUSD'),
      costComplete: true, // the refresher works this out from the daily rows
      burn: burn && { costPerHour: number(burn, 'costPerHour'), tokensPerMinute: number(burn, 'tokensPerMinute') },
      projection: projection && {
        remainingMinutes: number(projection, 'remainingMinutes'), cost: number(projection, 'totalCost'), tokens: number(projection, 'totalTokens'),
      },
      fromHistory: false,
    }
  })
}
