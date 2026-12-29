/** Contract between server and page. Only server/normalise.ts knows ccusage field names. */

export interface ModelUsage {
  model: string
  input: number
  output: number
  cacheCreate: number
  cacheRead: number
  /** total tokens as counted by ccusage */
  total: number
  /** USD; meaningless when priced is false */
  cost: number
  /** false when ccusage reports missingPricing, or total > 0 with cost 0 */
  priced: boolean
}

interface Saved { fromHistory: boolean }

export interface DailyRow extends Saved { date: string; agent: string; models: ModelUsage[] }

export interface SessionRow extends Saved {
  id: string
  agent: string
  lastActivity: string | null // ISO; ccusage gives none for some agents, such as Gemini
  firstActivity: string | null // Claude only
  project: string | null // Claude only
  models: ModelUsage[]
}

/** Claude only */
export interface ProjectDayRow extends Saved { date: string; project: string; models: ModelUsage[] }

/** Claude only. Gap blocks are dropped by the normaliser. */
export interface BlockRow extends Saved {
  id: string
  start: string // ISO
  end: string // ISO, scheduled end
  actualEnd: string | null
  active: boolean
  models: string[]
  input: number
  output: number
  cacheCreate: number
  cacheRead: number
  total: number
  cost: number
  /** false when any model in the block is unpriced elsewhere in the snapshot */
  costComplete: boolean
  burn: { costPerHour: number; tokensPerMinute: number } | null
  projection: { remainingMinutes: number; cost: number; tokens: number } | null
}

export type ReportName = 'usage' | 'claudeSessions' | 'projects' | 'blocks'
export interface ReportStatus { ok: boolean; error: string | null; lastSuccess: string | null }

export interface Snapshot {
  daily: DailyRow[]
  sessions: SessionRow[]
  projectDays: ProjectDayRow[]
  blocks: BlockRow[]
  meta: {
    updatedAt: string | null
    timezone: string // resolved IANA name
    reports: Record<ReportName, ReportStatus>
    /** live pricing was requested but offline prices were used */
    pricingFallback: boolean
    historySince: string | null // YYYY-MM-DD of first saved day
    /** set when saved history could not be read or written */
    historyError: string | null
    ccusageVersion: string | null
  }
}

export type WeekStart = 'monday' | 'sunday' | 'saturday'

export interface Settings {
  timezone: string | null // null = system
  weekStart: WeekStart
  priceSource: 'live' | 'offline'
  claudeCostMode: 'auto' | 'calculate' | 'display'
  blockHours: number // 1..24, default 5
  blockTokenLimit: number | 'max' | null
  monthlyBudget: number | null
  theme: 'system' | 'light' | 'dark'
  privacy: boolean
}

export const DEFAULT_SETTINGS: Settings = {
  timezone: null, weekStart: 'monday', priceSource: 'live', claudeCostMode: 'auto', blockHours: 5,
  blockTokenLimit: null, monthlyBudget: null, theme: 'system', privacy: false,
}

/*
 * HTTP API (JSON; errors are { error: string }):
 *   GET    /api/snapshot  -> Snapshot   cached/saved data, never runs ccusage
 *   POST   /api/refresh   -> Snapshot   runs ccusage; concurrent calls share one run
 *   GET    /api/settings  -> Settings
 *   PUT    /api/settings  (Partial<Settings>) -> Settings; 400 when invalid
 *   DELETE /api/history   -> Snapshot   (empty)
 */
