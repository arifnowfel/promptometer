/** Invented rows for tests. */
import type { BlockRow, DailyRow, ModelUsage, ProjectDayRow, SessionRow } from '../../shared/types.ts'

/** 10 input, 20 output, 30 cache create, 40 cache read per 100 tokens. cost null = unpriced. */
export function usage(model: string, total: number, cost: number | null): ModelUsage {
  return {
    model, input: total * 0.1, output: total * 0.2, cacheCreate: total * 0.3, cacheRead: total * 0.4,
    total, cost: cost ?? 0, priced: cost !== null,
  }
}
export const daily = (date: string, agent: string, ...models: ModelUsage[]): DailyRow =>
  ({ date, agent, models, fromHistory: false })
export const projectDay = (date: string, project: string, ...models: ModelUsage[]): ProjectDayRow =>
  ({ date, project, models, fromHistory: false })
export const session = (id: string, agent: string, lastActivity: string | null, ...models: ModelUsage[]): SessionRow =>
  ({ id, agent, lastActivity, firstActivity: null, project: null, models, fromHistory: false })
export const block = (start: string, total: number, extra: Partial<BlockRow> = {}): BlockRow => ({
  id: start, start, end: new Date(Date.parse(start) + 5 * 3600_000).toISOString(), actualEnd: null, active: false,
  models: ['model-a'], input: 0, output: total, cacheCreate: 0, cacheRead: 0, total, cost: 1, costComplete: true,
  fromHistory: false, burn: null, projection: null, ...extra,
})
