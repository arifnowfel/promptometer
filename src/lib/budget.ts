import type { DailyRow } from '../../shared/types.ts'
import { addDays, dayCount, dayInZone, nextPeriod, periodOf } from './dates.ts'
import { addTotals, sumModels, type Totals } from './money.ts'
import { filterDaily } from './select.ts'

export type Level = 'none' | 'ok' | 'warn' | 'over'
export interface MonthForecast { spent: Totals; forecast: number | null; level: Level; share: number | null }

export function levelOf(share: number | null): Level {
  if (share === null) return 'none'
  return share >= 1 ? 'over' : share >= 0.8 ? 'warn' : 'ok'
}

/** Pass rows for all dates and agents. With unpriced usage, forecast is a minimum. share = spent / budget as a fraction; level is 'none' without a budget. */
export function monthForecast(rows: DailyRow[], now: Date, tz: string, budget: number | null): MonthForecast {
  const to = dayInZone(now, tz)
  const from = periodOf(to, 'month', 'monday')
  const elapsed = dayCount({ from, to })
  const daysInMonth = dayCount({ from, to: addDays(nextPeriod(from, 'month'), -1) })
  const spent = addTotals(filterDaily(rows, { from, to }, null).map(r => sumModels(r.models)))
  const nothingPriced = spent.cost === 0 && spent.unpricedTokens > 0
  const share = budget ? spent.cost / budget : null
  return {
    spent,
    forecast: elapsed < 3 || nothingPriced ? null : spent.cost / elapsed * daysInMonth,
    level: levelOf(share),
    share,
  }
}
