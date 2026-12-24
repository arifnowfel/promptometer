import type { DailyRow } from '../../shared/types.ts'
import { agentName } from './agents.ts'
import { periodLabel, previousRange, type DateRange } from './dates.ts'
import type { Metric } from './group.ts'
import { addTotals, sumModels } from './money.ts'
import { filterDaily } from './select.ts'

/** Pass rows for all dates (already filtered by agent). change is a fraction: 0.25 = 25% more. reason says why change is null. */
export function compareRanges(rows: DailyRow[], range: DateRange, historySince: string | null, metric: Metric = 'cost'): { change: number | null; reason: string | null } {
  const none = (reason: string) => ({ change: null, reason })
  const before = previousRange(range)
  if (!historySince || before.from < historySince) return none('There is no saved history for the whole earlier period.')
  // An agent's older logs may have been deleted before history began, which would look like a rise in use.
  for (const agent of new Set(filterDaily(rows, range, null).map(r => r.agent))) {
    const first = rows.filter(r => r.agent === agent).map(r => r.date).sort()[0]!
    if (before.from < first) return none(`${agentName(agent)} records only go back to ${periodLabel(first, 'day')}, so there is no fair comparison.`)
  }
  const total = (r: DateRange) => addTotals(filterDaily(rows, r, null).map(d => sumModels(d.models)))
  const now = total(range)
  const then = total(before)
  if (metric === 'cost' && now.unpricedTokens + then.unpricedTokens > 0) {
    return none('Some usage has no price, so costs cannot be compared.')
  }
  if (then[metric] === 0) return none('There was no usage in the earlier period.')
  return { change: now[metric] / then[metric] - 1, reason: null }
}
