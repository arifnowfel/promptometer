const HOUR = 3_600_000
const DAY = 24 * HOUR

export const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone

/** Clock time in a zone, written as if it were UTC so that it can be calculated with. */
function clock(tz: string): (at: number) => number {
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
  })
  return (at) => {
    const p = Object.fromEntries(format.formatToParts(at).map((x) => [x.type, Number(x.value)])) as Record<string, number>
    return Date.UTC(p.year!, p.month! - 1, p.day, p.hour, p.minute, p.second)
  }
}

export function timeLabel(tz: string): (at: number) => string {
  const format = new Intl.DateTimeFormat('en-US', { timeZone: tz, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
  return (at) => format.format(at)
}

export interface Tick { at: number; label: string }

/** Axis ticks on whole days, or whole hours for up to two days, by the zone's own clock. */
export function timeTicks(from: number, to: number, tz: string, most: number): Tick[] {
  const wall = clock(tz)
  /** The moment the clock shows `w`, the first of two when it repeats, or the jump past it when it is skipped. */
  const instant = (w: number) => {
    const before = w - (wall(w - DAY) - (w - DAY))
    const after = w - (wall(w + DAY) - (w + DAY))
    return [before, after].sort((a, b) => a - b).find((at) => wall(at) === w) ?? before
  }
  const span = to - from
  const step = span <= 2 * DAY
    ? HOUR * ([1, 2, 3, 6].find((h) => span / (h * HOUR) <= most) ?? 12)
    : DAY * ([1, 2, 3, 7, 14, 30, 61, 91, 182].find((d) => span / (d * DAY) <= most) ?? Math.max(365, Math.ceil(span / DAY / most)))
  const day = new Intl.DateTimeFormat('en-US', { timeZone: tz, month: 'short', day: 'numeric' })
  const hour = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric' })
  const ticks: Tick[] = []
  for (let w = Math.floor((wall(from) - DAY) / step) * step; w <= wall(to) + DAY; w += step) {
    const at = instant(w)
    if (at >= from && at <= to && at > (ticks.at(-1)?.at ?? -Infinity)) ticks.push({ at, label: (w % DAY === 0 ? day : hour).format(at) })
  }
  return ticks
}
