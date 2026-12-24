import type { DailyRow, WeekStart } from '../../shared/types.ts'
import { agentName } from './agents.ts'
import { monthForecast } from './budget.ts'
import { compareRanges } from './compare.ts'
import { dayCount, dayInZone, periodLabel, periodOf, type DateRange } from './dates.ts'
import { groupByAgent, groupByPeriod } from './group.ts'
import { addTotals, cacheShare, formatTokens, formatUsd, sumModels } from './money.ts'
import { filterDaily } from './select.ts'

export interface InsightInput {
  /** all dates, already filtered by agent */
  daily: DailyRow[]
  range: DateRange
  now: Date
  tz: string
  weekStart: WeekStart
  /** null when unset, or when an agent filter is on (the budget covers all agents) */
  budget: number | null
  historySince: string | null
}

function percent(share: number): string {
  if (share < 0.01) return 'less than 1%'
  if (share > 0.99 && share < 1) return 'more than 99%'
  return `${Math.round(share * 100)}%`
}

/** This week's top day when the range covers this week so far, otherwise the range's. */
function peakDay(rows: DailyRow[], { range, now, tz, weekStart }: InsightInput): string | null {
  const today = dayInZone(now, tz)
  const week = periodOf(today, 'week', weekStart)
  const activeDays = (r: DailyRow[]) => groupByPeriod(r, 'day', weekStart).filter(g => g.totals.tokens > 0)
  const thisWeek = range.from <= week && range.to >= today ? activeDays(filterDaily(rows, { from: week, to: today }, null)) : []
  const useWeek = thisWeek.length > 1
  const days = useWeek ? thisWeek : activeDays(rows)
  if (days.length < 2) return null
  const metric = days.some(d => d.totals.unpricedTokens > 0) ? 'tokens' : 'cost'
  const top = days.reduce((a, b) => b.totals[metric] > a.totals[metric] ? b : a)
  const name = useWeek
    ? new Date(top.key + 'T00:00:00Z').toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' })
    : periodLabel(top.key, 'day')
  const when = useWeek ? 'this week' : 'in this period'
  return metric === 'cost'
    ? `${name} was your most expensive day ${when}, at ${formatUsd(top.totals.cost)}.`
    : `${name} was your busiest day ${when}, with ${formatTokens(top.totals.tokens)} tokens.`
}

/** At most 5 sentences, most useful first. Never mentions projects or sessions, so it is safe in privacy mode. */
export function buildInsights(input: InsightInput): string[] {
  const { daily, range, now, tz, weekStart, budget, historySince } = input
  const rows = filterDaily(daily, range, null)
  const totals = addTotals(rows.map(r => sumModels(r.models)))
  if (totals.tokens === 0) return []
  const out: string[] = []

  if (budget) {
    const { spent, forecast, level } = monthForecast(daily, now, tz, budget)
    const month = periodLabel(periodOf(dayInZone(now, tz), 'month', weekStart), 'month').split(' ')[0]
    if (level === 'over') {
      out.push(`You have passed your ${formatUsd(budget)} budget for ${month}, with ${spent.unpricedTokens > 0 ? 'at least ' : ''}an estimated ${formatUsd(spent.cost)} so far.`)
    } else if (forecast !== null && forecast > budget) {
      const about = spent.unpricedTokens > 0 ? 'at least' : 'about'
      out.push(`At this pace ${month} will cost ${about} ${formatUsd(forecast)}, above your ${formatUsd(budget)} budget.`)
    }
  }

  if (totals.unpricedTokens > 0) {
    out.push(`${percent(totals.unpricedTokens / totals.tokens)} of your tokens have no known price, so the real cost is higher than shown.`)
  }

  const days = dayCount(range)
  const before = days === 1 ? 'on the day before' : `in the ${days} days before`
  const cost = compareRanges(daily, range, historySince).change
  const change = cost ?? compareRanges(daily, range, historySince, 'tokens').change
  if (change !== null && Math.abs(change) >= 0.01) {
    const what = cost !== null ? 'Your estimated cost' : 'Your token use'
    out.push(`${what} was ${percent(Math.abs(change))} ${change > 0 ? 'higher' : 'lower'} than ${before}.`)
  }

  const peak = peakDay(rows, input)
  if (peak) out.push(peak)

  const metric = totals.unpricedTokens > 0 || totals.cost === 0 ? 'tokens' : 'cost'
  const agents = groupByAgent(rows).sort((a, b) => b.totals[metric] - a.totals[metric])
  if (agents.length > 1) {
    const share = percent(agents[0]!.totals[metric] / totals[metric])
    out.push(`${agentName(agents[0]!.key)} made up ${share} of your ${metric === 'cost' ? 'estimated cost' : 'tokens'}.`)
  }

  const cached = cacheShare(totals)
  if (cached) out.push(`${percent(cached)} of your input tokens were read from cache.`)

  return out.slice(0, 5).map(s => s[0]!.toUpperCase() + s.slice(1))
}
