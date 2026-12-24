import type { DailyRow, ModelUsage, ProjectDayRow, WeekStart } from '../../shared/types.ts'
import { agentName } from './agents.ts'
import { nextPeriod, periodOf, type DateRange, type PeriodUnit } from './dates.ts'
import { addTotals, sumModels, type Totals } from './money.ts'

export type Metric = 'cost' | 'tokens'
/** key: agent id, model name, project name, or first day of the period */
export interface Group { key: string; totals: Totals; fromHistory: boolean }
/** Any row with models: daily, session or project-day. */
export interface UsageRow { models: ModelUsage[]; fromHistory: boolean }

export interface Series { key: string; values: number[] }
export interface SeriesResult { periods: string[]; series: Series[] }

export interface FlowNode { id: string; name: string; kind: 'agent' | 'model' | 'type'; key: string }
export interface FlowLink { source: string; target: string; value: number }

function group<R extends UsageRow>(rows: R[], keyOf: (row: R) => string): Map<string, Group> {
  const groups = new Map<string, Group>()
  for (const row of rows) {
    const key = keyOf(row)
    const old = groups.get(key)
    const totals = sumModels(row.models)
    groups.set(key, old
      ? { key, totals: addTotals([old.totals, totals]), fromHistory: old.fromHistory || row.fromHistory }
      : { key, totals, fromHistory: row.fromHistory })
  }
  return groups
}
const largestFirst = (groups: Map<string, Group>) =>
  [...groups.values()].sort((a, b) => b.totals.cost - a.totals.cost || b.totals.tokens - a.totals.tokens)
/** One row per model, so each row has exactly one. */
const splitByModel = <R extends UsageRow>(rows: R[]): R[] => rows.flatMap(r => r.models.map(m => ({ ...r, models: [m] })))

/** groupByAgent, groupByModel and groupByProject sort by cost, then tokens, largest first. */
export function groupByAgent(rows: (UsageRow & { agent: string })[]): Group[] {
  return largestFirst(group(rows, r => r.agent))
}
export function groupByModel(rows: UsageRow[]): Group[] {
  return largestFirst(group(splitByModel(rows), r => r.models[0]!.model))
}
export function groupByProject(rows: ProjectDayRow[]): Group[] {
  return largestFirst(group(rows, r => r.project))
}
/** Oldest first with empty periods filled; pass range to also fill before the first and after the last row. */
export function groupByPeriod(rows: (UsageRow & { date: string })[], unit: PeriodUnit, weekStart: WeekStart, range?: DateRange): Group[] {
  const groups = group(rows, r => periodOf(r.date, unit, weekStart))
  const starts = [...groups.keys()]
  if (range) starts.push(periodOf(range.from, unit, weekStart), periodOf(range.to, unit, weekStart))
  starts.sort()
  const last = starts.at(-1)
  const filled: Group[] = []
  for (let key = starts[0]; key && last && key <= last; key = nextPeriod(key, unit)) {
    filled.push(groups.get(key) ?? { key, totals: addTotals([]), fromHistory: false })
  }
  return filled
}
/** One series per agent or model, largest first; values line up with periods (first days). Unpriced usage adds 0 to cost. */
export function seriesBy(rows: DailyRow[], unit: PeriodUnit, weekStart: WeekStart, by: 'agent' | 'model', metric: Metric, range?: DateRange): SeriesResult {
  const periods = groupByPeriod(rows, unit, weekStart, range).map(g => g.key)
  const keyOf = (r: DailyRow) => by === 'agent' ? r.agent : r.models[0]!.model
  const split = by === 'agent' ? rows : splitByModel(rows)
  const series = [...group(split, keyOf).keys()].map(key => {
    const byPeriod = group(split.filter(r => keyOf(r) === key), r => periodOf(r.date, unit, weekStart))
    return { key, values: periods.map(p => byPeriod.get(p)?.totals[metric] ?? 0) }
  })
  const size = (s: Series) => s.values.reduce((a, b) => a + b, 0)
  return { periods, series: series.sort((a, b) => size(b) - size(a)) }
}
/** Agent -> model -> token type, valued in tokens. Node ids are prefixed, so names never clash. */
export function tokenFlow(rows: DailyRow[]): { nodes: FlowNode[]; links: FlowLink[] } {
  const nodes = new Map<string, FlowNode>()
  const links = new Map<string, FlowLink>()
  const node = (kind: FlowNode['kind'], key: string, name: string) => {
    const id = `${kind}:${key}`
    if (!nodes.has(id)) nodes.set(id, { id, name, kind, key })
    return id
  }
  const link = (source: string, target: string, value: number) => {
    const id = JSON.stringify([source, target])
    const found = links.get(id)
    if (found) found.value += value
    else links.set(id, { source, target, value })
  }
  for (const row of rows) {
    for (const m of row.models) {
      if (m.total <= 0) continue
      const model = node('model', m.model, m.model)
      link(node('agent', row.agent, agentName(row.agent)), model, m.total)
      const other = m.total - m.input - m.output - m.cacheCreate - m.cacheRead
      for (const [key, name, value] of [
        ['input', 'Input', m.input], ['output', 'Output', m.output], ['cacheCreate', 'Cache written', m.cacheCreate],
        ['cacheRead', 'Cache read', m.cacheRead], ['other', 'Other', other],
      ] as const) {
        if (value > 0) link(model, node('type', key, name), value)
      }
    }
  }
  const order = { agent: 0, model: 1, type: 2 }
  return { nodes: [...nodes.values()].sort((a, b) => order[a.kind] - order[b.kind]), links: [...links.values()] }
}
