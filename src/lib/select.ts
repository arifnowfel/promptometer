import type { BlockRow, DailyRow, ProjectDayRow, SessionRow, WeekStart } from '../../shared/types.ts'
import { addDays, dayInZone, nextPeriod, periodOf, type DateRange, type PeriodUnit } from './dates.ts'

const inRange = (day: string, r: DateRange) => day >= r.from && day <= r.to

/** agent null means all agents. */
export function filterDaily(rows: DailyRow[], range: DateRange, agent: string | null): DailyRow[] {
  return rows.filter(r => inRange(r.date, range) && (agent === null || r.agent === agent))
}
/** A session belongs to the day of its last activity in tz. One without a date belongs to no day, so it needs undated (all time). */
export function filterSessions(rows: SessionRow[], range: DateRange, agent: string | null, tz: string, undated = false): SessionRow[] {
  return rows.filter(r => (agent === null || r.agent === agent)
    && (r.lastActivity === null ? undated : inRange(dayInZone(r.lastActivity, tz), range)))
}
export function filterProjectDays(rows: ProjectDayRow[], range: DateRange): ProjectDayRow[] {
  return rows.filter(r => inRange(r.date, range))
}
/** A block belongs to the day it starts in tz. */
export function filterBlocks(rows: BlockRow[], range: DateRange, tz: string): BlockRow[] {
  return rows.filter(r => inRange(dayInZone(r.start, tz), range))
}
/** Widens a range to the whole periods it overlaps; filter with this before grouping by week or month. */
export function expandToPeriods(range: DateRange, unit: PeriodUnit, weekStart: WeekStart): DateRange {
  const last = periodOf(range.to, unit, weekStart)
  return { from: periodOf(range.from, unit, weekStart), to: addDays(nextPeriod(last, unit), -1) }
}
