import type { DateRange, PeriodUnit, RangePreset } from '../lib/dates.ts'

export const PAGES = ['overview', 'trends', 'agents', 'models', 'sessions', 'projects', 'blocks'] as const
export type Page = (typeof PAGES)[number]
export type Metric = 'cost' | 'tokens'

export interface Filters {
  preset: RangePreset
  custom: DateRange | null
  agent: string | null
  metric: Metric
}
/** Page and filters both live in the address, so Back undoes a filter as well as a page change. */
export interface Route extends Filters {
  page: Page
  /** agent ID, or refOf() of a project or session */
  id: string | null
  model: string | null
  /** Sessions only: refOf() of the project to show */
  project: string | null
  /** Trends only */
  unit: PeriodUnit
  /** Trends only */
  by: 'agent' | 'model'
}

const DAY = /^\d{4}-\d{2}-\d{2}$/
const isDay = (s: string | undefined): s is string =>
  s !== undefined && DAY.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().startsWith(s)

const decode = (s: string) => {
  try { return decodeURIComponent(s) } catch { return s }
}

export function parseHash(hash: string): Route {
  const [path = '', query = ''] = hash.replace(/^#\/?/, '').split('?')
  const [page, id] = path.split('/')
  const params = new URLSearchParams(query)
  const range = params.get('range') ?? '30d'
  const [from, to] = range.split('..')
  const custom = isDay(from) && isDay(to) ? (from <= to ? { from, to } : { from: to, to: from }) : null
  const known = (['7d', '30d', 'month', 'all'] as const).find((p) => p === range)
  return {
    page: PAGES.find((p) => p === page) ?? 'overview',
    id: id ? decode(id) : null,
    model: params.get('model'),
    project: page === 'sessions' ? params.get('project') : null,
    unit: (['week', 'month'] as const).find((u) => u === params.get('unit')) ?? 'day',
    by: params.get('by') === 'model' ? 'model' : 'agent',
    preset: custom ? 'custom' : (known ?? '30d'),
    custom,
    agent: params.get('agent'),
    metric: params.get('metric') === 'tokens' ? 'tokens' : 'cost',
  }
}

export function toHash(r: Route): string {
  const params = new URLSearchParams()
  if (r.preset === 'custom' && r.custom) params.set('range', `${r.custom.from}..${r.custom.to}`)
  else if (r.preset !== '30d' && r.preset !== 'custom') params.set('range', r.preset)
  if (r.agent) params.set('agent', r.agent)
  if (r.metric !== 'cost') params.set('metric', r.metric)
  if (r.model) params.set('model', r.model)
  if (r.page === 'sessions' && r.project) params.set('project', r.project)
  if (r.page === 'trends' && r.unit !== 'day') params.set('unit', r.unit)
  if (r.page === 'trends' && r.by !== 'agent') params.set('by', r.by)
  const query = params.toString()
  return `#/${r.page}${r.id ? `/${encodeURIComponent(r.id)}` : ''}${query ? `?${query}` : ''}`
}

/** What the current page is about, as filters for Sessions. */
export function sessionScope({ page, id, agent, model }: Route): Pick<Route, 'agent' | 'model' | 'project'> {
  if (page === 'projects' && id) return { agent: null, model: null, project: id }
  return { agent: page === 'agents' && id ? id : agent, model: page === 'models' ? model : null, project: null }
}

/** Short code for a project or session, so the address and browser history never hold its real name. */
export function refOf(name: string): string {
  let a = 0x811c9dc5
  let b = 0x1b873593
  for (let i = 0; i < name.length; i++) {
    const c = name.charCodeAt(i)
    a = Math.imul(a ^ c, 0x01000193)
    b = Math.imul(b ^ c, 0x5bd1e995)
    b ^= b >>> 13
  }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36)
}
