import type { BlockRow, DailyRow, ModelUsage } from '../shared/types.ts'
import type { Host, RunResult, StoredReport } from './host.ts'
import { applyChange } from './merge.ts'

/** A computer in memory. Tests may change its fields, or replace any Host function. */
export interface MemoryHost extends Host {
  /** Every ccusage run so far */
  runs: { args: string[]; timeoutMs: number }[]
  settings: string | null
  /** Text of the user's own ccusage config files */
  userConfigs: string[]
  /** Text of the config we wrote last */
  config: string | null
  /** Saved reports by `kind|context`. Two hosts can share one map, like two copies of the app. */
  history: Map<string, StoredReport>
}

export function createMemoryHost(ccusage: (args: string[]) => RunResult | Promise<RunResult>): MemoryHost {
  const stored = (kind: string, context: string) => host.history.get(`${kind}|${context}`) ?? { rows: [], savedAt: null }
  const host: MemoryHost = {
    runs: [], settings: null, userConfigs: [], config: null, history: new Map(),
    async runCcusage(args, timeoutMs) {
      host.runs.push({ args, timeoutMs })
      return ccusage(args)
    },
    ccusageVersion: async () => '1.2.3',
    readUserConfigs: async () => host.userConfigs,
    async writeConfig(text) {
      host.config = text
      return 'config.json'
    },
    readSettings: async () => host.settings,
    async writeSettings(text) { host.settings = text },
    async setSettingsAside() {
      if (host.settings === null) throw new Error('no settings file')
      host.settings = null
      return 'settings.json.damaged-1'
    },
    historyNotice: async () => null,
    loadHistory: async wanted => wanted.map(({ kind, context }) => stored(kind, context)),
    async saveHistory(changes) {
      if (changes.some(c => stored(c.kind, c.context).savedAt !== c.basedOn)) return 'changed'
      for (const c of changes) host.history.set(`${c.kind}|${c.context}`, applyChange(stored(c.kind, c.context), c))
      return 'saved'
    },
    async clearHistory() { host.history.clear() },
  }
  return host
}

export function model(total: number, cost = 1, name = 'm'): ModelUsage {
  return { model: name, input: total, output: 0, cacheCreate: 0, cacheRead: 0, total, cost, priced: cost > 0 }
}
export function daily(date: string, agent: string, total: number, cost = 1): DailyRow {
  return { date, agent, models: [model(total, cost)], fromHistory: false }
}
export function block(start: string, total: number, extra: Partial<BlockRow> = {}): BlockRow {
  const end = new Date(Date.parse(start) + 5 * 3_600_000).toISOString()
  return {
    id: start, start, end, actualEnd: null, active: false, models: ['m'], input: total, output: 0, cacheCreate: 0,
    cacheRead: 0, total, cost: 1, costComplete: true, burn: null, projection: null, fromHistory: false, ...extra,
  }
}
