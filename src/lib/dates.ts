import type { WeekStart } from '../../shared/types.ts'

export type RangePreset = '7d' | '30d' | 'month' | 'all' | 'custom'
export type PeriodUnit = 'day' | 'week' | 'month'
/** Inclusive YYYY-MM-DD days. */
export interface DateRange { from: string; to: string }

const DAY_MS = 86_400_000
const WEEK_START: Record<WeekStart, number> = { sunday: 0, monday: 1, saturday: 6 }
const formatters = new Map<string, Intl.DateTimeFormat>()

// Days are counted in UTC, where every day has 24 hours, so clock changes cannot shift them.
const toMs = (day: string) => Date.parse(day + 'T00:00:00Z')
const toDay = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const format = (day: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' }).format(toMs(day))

/** The calendar day of an instant in an IANA timezone. */
export function dayInZone(d: Date | string, tz: string): string {
  if (typeof d === 'string' && /^\d{4}-\d\d-\d\d$/.test(d)) return d
  let f = formatters.get(tz)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })
    formatters.set(tz, f)
  }
  const parts = Object.fromEntries(f.formatToParts(new Date(d)).map(p => [p.type, p.value]))
  return `${parts.year}-${parts.month}-${parts.day}`
}
export function addDays(day: string, n: number): string {
  return toDay(toMs(day) + n * DAY_MS)
}
/** Number of days in the range, counting both ends. */
export function dayCount(r: DateRange): number {
  return (toMs(r.to) - toMs(r.from)) / DAY_MS + 1
}
/** firstDay: earliest day with data. A custom range is cut to firstDay..today; one wholly outside becomes the empty day just before or after. */
export function resolveRange(preset: RangePreset, custom: DateRange | null, now: Date, tz: string, firstDay: string | null): DateRange {
  const today = dayInZone(now, tz)
  if (preset === 'custom' && custom) {
    const [from, to] = [custom.from, custom.to].sort() as [string, string]
    const first = firstDay && firstDay < today ? firstDay : today
    if (to < first) return { from: addDays(first, -1), to: addDays(first, -1) }
    if (from > today) return { from: addDays(today, 1), to: addDays(today, 1) }
    return { from: from < first ? first : from, to: to > today ? today : to }
  }
  if (preset === '7d') return { from: addDays(today, -6), to: today }
  if (preset === 'month') return { from: periodOf(today, 'month', 'monday'), to: today }
  if (preset === 'all') return { from: firstDay && firstDay < today ? firstDay : today, to: today }
  return { from: addDays(today, -29), to: today }
}
/** The equally long range that ends the day before r starts. */
export function previousRange(r: DateRange): DateRange {
  return { from: addDays(r.from, -dayCount(r)), to: addDays(r.from, -1) }
}
/** First day of the period containing day. */
export function periodOf(day: string, unit: PeriodUnit, weekStart: WeekStart): string {
  if (unit === 'day') return day
  if (unit === 'month') return day.slice(0, 8) + '01'
  const weekday = new Date(toMs(day)).getUTCDay()
  return addDays(day, -((weekday - WEEK_START[weekStart] + 7) % 7))
}
/** First day of the next period; takes a period's first day. */
export function nextPeriod(period: string, unit: PeriodUnit): string {
  if (unit === 'day') return addDays(period, 1)
  if (unit === 'week') return addDays(period, 7)
  return addDays(period, 31).slice(0, 8) + '01'
}
/** Takes a period's first day: "Dec 25, 2026", "Dec 21 – 27, 2026" or "December 2026". */
export function periodLabel(period: string, unit: PeriodUnit): string {
  if (unit === 'day') return format(period, { month: 'short', day: 'numeric', year: 'numeric' })
  if (unit === 'month') return format(period, { month: 'long', year: 'numeric' })
  const end = addDays(period, 6)
  const endLabel = periodLabel(end, 'day')
  if (period.slice(0, 7) === end.slice(0, 7)) {
    return `${format(period, { month: 'short', day: 'numeric' })} – ${format(end, { day: 'numeric' })}, ${end.slice(0, 4)}`
  }
  const sameYear = period.slice(0, 4) === end.slice(0, 4)
  return `${sameYear ? format(period, { month: 'short', day: 'numeric' }) : periodLabel(period, 'day')} – ${endLabel}`
}
