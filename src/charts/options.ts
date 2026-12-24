/** Pure functions that turn chart props into ECharts options. No DOM access outside tooltip formatters. */
import { limitShare } from '../lib/money.ts'
import type { EChartsCoreOption } from 'echarts/core'
import type { WeekStart } from '../../shared/types.ts'
import { PALETTE, RAMP, inkOn, withAlpha } from './theme.ts'
import type { Colors } from './theme.ts'
import { renderTip, valueText } from './tip.ts'
import type { Tip } from './tip.ts'
import { browserZone, timeLabel, timeTicks } from './zone.ts'
import type {
  BlockTimelineProps, CalendarDay, CalendarHeatmapProps, Format, GaugeChartProps, SankeyChartProps, ScatterChartProps, ShareItem,
  TrendChartProps, TrendSeries,
} from './types.ts'

/** Data items carry their own tooltip content and the value to hand to onSelect. */
export interface Item { tip: Tip; pick: string }
interface FormatterParams { data?: Partial<Item>; dataIndex: number }

const clean = (n: number) => (Number.isFinite(n) && n > 0 ? n : 0)
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0)
const percent = (share: number) => (share > 0 && share < 0.001 ? '<0.1%' : `${(share * 100).toLocaleString('en-US', { maximumFractionDigits: share < 0.1 ? 1 : 0 })}%`)

const tooltip = (c: Colors, extra: object = {}) => ({
  trigger: 'item', confine: true, backgroundColor: c.surface, borderColor: c.border, borderWidth: 1, padding: [8, 10],
  textStyle: { color: c.text, fontFamily: c.font, fontSize: 12 },
  formatter: (p: FormatterParams) => renderTip(p.data?.tip ?? null),
  ...extra,
})
const legend = (c: Colors, extra: object = {}) => ({
  type: 'scroll', icon: 'roundRect', itemWidth: 10, itemHeight: 10, itemGap: 14, left: 0, top: 0,
  textStyle: { color: c.muted, fontFamily: c.font, fontSize: 12, width: 160, overflow: 'truncate' },
  pageTextStyle: { color: c.muted }, pageIconColor: c.text, pageIconInactiveColor: c.border, ...extra,
})
const axisText = (c: Colors, extra: object = {}) => ({ color: c.muted, fontFamily: c.font, fontSize: 11, hideOverlap: true, ...extra })
/** Grid margins count from the axis labels, not from the axis line. */
const KEEP_LABELS = { outerBoundsMode: 'same', outerBoundsContain: 'axisLabel' }
const valueAxis = (c: Colors, format: Format, extra: object = {}) => ({
  type: 'value', splitNumber: 4, axisLine: { show: false }, axisTick: { show: false }, axisLabel: axisText(c, { formatter: format }),
  splitLine: { lineStyle: { color: c.border } }, ...extra,
})

/** ECharts identifies series and legend entries by name, so repeated names get a number. */
export function uniqueNames(names: string[]): string[] {
  const used = new Set<string>()
  return names.map((name) => {
    let unique = name
    for (let n = 2; used.has(unique); n++) unique = `${name} (${n})`
    used.add(unique)
    return unique
  })
}

/**
 * ECharts keeps a series in its old place when its id is still there, which breaks the stacking order once a filter changes
 * the list. Ids by position keep the order, and updates still move the marks instead of replaying the entry animation.
 */
export const positioned = (series: object[]) => series.map((s, i) => ({ ...s, id: `s${i}` }))

const amount = (n: number, format: Format, partial?: boolean) => `${partial ? 'at least ' : ''}${format(n)}`

// ---- Trend

export interface Zoom { from: { label: string; index: number }; to: { label: string; index: number } }

export function makeZoom(labels: string[], a: number, b: number): Zoom | null {
  const from = Math.max(0, Math.min(a, b))
  const to = Math.min(labels.length - 1, Math.max(a, b))
  if (to <= from) return null
  return { from: { label: labels[from]!, index: from }, to: { label: labels[to]!, index: to } }
}

/** Finds a zoom again after the labels changed. Null once it no longer fits, which shows everything. */
export function resolveZoom(labels: string[], zoom: Zoom | null): [number, number] | null {
  if (!zoom) return null
  const find = ({ label, index }: Zoom['from']) => (labels[index] === label ? index : labels.indexOf(label))
  const from = find(zoom.from)
  const to = find(zoom.to)
  return from >= 0 && to > from ? [from, to] : null
}

export function trendTip(labels: string[], series: TrendSeries[], format: Format, i: number, partial?: boolean[]): Tip {
  const names = uniqueNames(series.map((s) => s.name))
  const rows = series
    .map((s, k) => ({ name: names[k]!, color: s.color, n: clean(s.values[i] ?? 0) }))
    .filter((r) => r.n > 0)
    .sort((a, b) => b.n - a.n)
  const tip: Tip = { title: labels[i] ?? '', rows: rows.slice(0, 10).map(({ name, color, n }) => ({ name, color, value: format(n) })) }
  if (rows.length > 10) tip.rows.push({ name: `${rows.length - 10} more`, value: format(sum(rows.slice(10).map((r) => r.n))) })
  const atLeast = partial?.[i]
  if (rows.length > 1 || (rows.length && atLeast)) tip.rows.push({ name: atLeast ? 'Total, at least' : 'Total', value: format(sum(rows.map((r) => r.n))) })
  if (!rows.length) tip.rows.push({ value: atLeast ? 'No price' : 'No value' })
  return tip
}

/** Axis text: "Dec 1, 2026" becomes "Dec 1" when every label is in the same year. */
export function axisNames(labels: string[]): string[] {
  const years = new Set(labels.flatMap((l) => l.match(/\b\d{4}\b/g) ?? []))
  return years.size === 1 && labels.every((l) => /, \d{4}$/.test(l)) ? labels.map((l) => l.slice(0, -6)) : labels
}

export function trendOption(p: Pick<TrendChartProps, 'labels' | 'series' | 'kind' | 'format' | 'partial'>, c: Colors, zoom: Zoom | null): EChartsCoreOption {
  const { labels, series, format } = p
  const names = uniqueNames(series.map((s) => s.name))
  // An area needs two points, and hundreds of bars would be too thin to see and slow to draw.
  const bar = labels.length === 1 || (p.kind === 'bar' && labels.length <= 400)
  const [from, to] = resolveZoom(labels, zoom) ?? [0, labels.length - 1]
  const top = labels.map((_, i) => series.findLastIndex((s) => clean(s.values[i] ?? 0) > 0))
  const many = series.length > 1
  const axis = axisNames(labels)
  const short = new Map(labels.map((l, i) => [l, axis[i]!]))
  return {
    textStyle: { fontFamily: c.font },
    grid: { ...KEEP_LABELS, left: 4, right: 16, top: many ? 40 : 16, bottom: 4 },
    legend: legend(c, { show: many, data: names }),
    tooltip: tooltip(c, {
      trigger: 'axis',
      axisPointer: bar ? { type: 'shadow', shadowStyle: { color: withAlpha(c.muted, 0.12) } } : { type: 'line', lineStyle: { color: c.muted, type: 'solid' } },
      formatter: (params: FormatterParams[]) => renderTip(params[0] ? trendTip(labels, series, format, params[0].dataIndex, p.partial) : null),
    }),
    xAxis: {
      type: 'category', data: labels, boundaryGap: bar, axisTick: { show: false }, axisLine: { lineStyle: { color: c.border } },
      axisLabel: axisText(c, { formatter: (label: string) => short.get(label) ?? label }),
    },
    yAxis: valueAxis(c, format),
    // Holds the zoom only. TrendChart handles the dragging, so the wheel still scrolls the page.
    dataZoom: [{ id: 'zoom', type: 'inside', disabled: true, startValue: from, endValue: to }],
    series: series.map((s, k) => {
      const base = { id: names[k], name: names[k], stack: 'all', color: s.color, emphasis: { focus: 'none' } }
      const values = labels.map((_, i) => clean(s.values[i] ?? 0))
      return bar
        ? {
            ...base, type: 'bar', barMaxWidth: 24,
            itemStyle: { color: s.color, borderColor: c.surface, borderWidth: many ? 1 : 0 },
            data: values.map((value, i) => ({ value: value || null, itemStyle: { borderRadius: top[i] === k ? [4, 4, 0, 0] : 0 } })),
          }
        : {
            ...base, type: 'line', showSymbol: false, symbol: 'circle', symbolSize: 8,
            // On a stack, a line would show the total in the colour of the last series.
            lineStyle: { width: many ? 0 : 2, color: s.color, join: 'round', cap: 'round' },
            itemStyle: { color: s.color, borderColor: c.surface, borderWidth: 2 },
            areaStyle: { color: s.color, opacity: many ? 0.85 : 0.12 }, data: values,
          }
    }),
  }
}

// ---- Calendar

const DAY = 86_400_000
const dayNumber = (date: string) => Date.parse(`${date}T00:00:00Z`) / DAY
const FIRST_DAY: Record<WeekStart, number> = { sunday: 0, monday: 1, saturday: 6 }
const niceDate = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })

const CAL = { left: 44, top: 26, bottom: 40, gap: 34 }
export interface CalendarLayout { parts: { from: string; to: string }[]; cell: [number, number]; height: number; vertical: boolean }

/** Three years. More would be thousands of pixels tall and slow to draw. */
export const CALENDAR_DAYS = 1096

/** Splits long ranges into rows of a year, half-year or quarter so that cells stay large enough to hit. */
export function calendarLayout(days: CalendarDay[], width: number, weekStart: WeekStart = 'monday'): CalendarLayout {
  const dates = days.map((d) => d.date).sort()
  const first = dates[0] ?? '1970-01-01'
  const last = dates.at(-1) ?? first
  const room = width - CAL.left - 8
  const weekday = (date: string) => (dayNumber(date) + 11 - FIRST_DAY[weekStart]) % 7 // 0 = first row; 1970-01-01 was a Thursday
  const weeksIn = (from: string, to: string) => Math.ceil((weekday(from) + dayNumber(to) - dayNumber(from) + 1) / 7)
  let parts = [{ from: first, to: last }]
  if (weeksIn(first, last) > Math.min(54, room / 11)) {
    const months = [12, 6, 3].find((m) => (m * 4.5 + 1) * 11 <= room) ?? 3
    const byPart = new Map<string, { from: string; to: string }>()
    for (const date of dates) {
      const key = `${date.slice(0, 4)}-${Math.floor((Number(date.slice(5, 7)) - 1) / months)}`
      const part = byPart.get(key)
      if (part) part.to = date
      else byPart.set(key, { from: date, to: date })
    }
    parts = [...byPart.values()]
  }
  const weeks = Math.max(...parts.map((p) => weeksIn(p.from, p.to)))
  if (weeks <= 6) {
    // A few weeks as columns would leave the card empty, so show them like a wall calendar: one row a week.
    const h = weeks <= 2 ? 56 : 40
    return { parts, cell: [Math.max(11, Math.min(120, Math.floor(room / 7))), h], height: CAL.top + weeks * h + CAL.bottom, vertical: true }
  }
  const w = Math.max(6, Math.min(56, Math.floor(room / weeks)))
  const h = Math.max(11, Math.min(26, w))
  return { parts, cell: [w, h], height: CAL.top + parts.length * 7 * h + (parts.length - 1) * CAL.gap + CAL.bottom, vertical: false }
}

/** Up to five colour steps holding equal numbers of days, so one huge day does not wash out the rest. */
export function calendarSteps(days: CalendarDay[]): { min: number; max: number }[] {
  const values = days.map((d) => clean(d.value)).filter(Boolean).sort((a, b) => a - b)
  if (!values.length) return []
  const steps = Math.min(5, new Set(values).size)
  const edges = [...new Set(Array.from({ length: steps }, (_, i) => values[Math.floor((i * values.length) / steps)]!))]
  return edges.map((min, i) => ({ min, max: edges[i + 1] ?? values.at(-1)! }))
}

export const calendarTip = (d: CalendarDay, format: Format): Tip => ({ title: niceDate(d.date), rows: [{ value: valueText(d.value, format) }] })

export function calendarOption(p: Pick<CalendarHeatmapProps, 'days' | 'format' | 'weekStart'>, c: Colors, width: number): EChartsCoreOption {
  const { parts, cell, vertical } = calendarLayout(p.days, width, p.weekStart)
  const steps = calendarSteps(p.days)
  const ramp = RAMP[c.theme]
  const colorOf = (i: number) => (steps.length === 1 ? ramp[2]! : ramp[Math.round((i * (ramp.length - 1)) / (steps.length - 1))]!)
  const names = steps.map((s, i) => (steps.length === 1 ? p.format(s.min) : i === 0 ? `under ${p.format(s.max)}` : `${p.format(s.min)}+`))
  const fits = sum(names.map((name) => name.length * 5.8 + 29)) - 12 <= width
  // In the wall calendar the month is written in its first square, because ECharts puts month labels between rows.
  const monthInCell = vertical && cell[0] >= 44
  const firstDate = parts[0]!.from
  const dayText = (date: string) => {
    const day = Number(date.slice(8))
    return monthInCell && (day === 1 || date === firstDate)
      ? `${new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' })} ${day}` : String(day)
  }
  const stepOf = (v: number) => steps.findLastIndex((s) => v >= s.min)
  return {
    textStyle: { fontFamily: c.font },
    tooltip: tooltip(c),
    visualMap: {
      type: 'piecewise', show: steps.length > 0, orient: 'horizontal', left: 0, bottom: 0, selectedMode: false,
      padding: 0, textGap: 5, itemWidth: 12, itemHeight: 12, itemGap: 12, itemSymbol: 'roundRect', textStyle: { color: c.muted, fontFamily: c.font, fontSize: 11 },
      outOfRange: { color: c.surface2 },
      pieces: steps.map((s, i) => ({
        gte: s.min, ...(i < steps.length - 1 ? { lt: s.max } : {}), color: colorOf(i),
        // In a narrow card only the ends are named, rather than cutting an amount short.
        label: fits || i === 0 || i === steps.length - 1 ? names[i] : ' ', // an empty label would make ECharts print raw numbers
      })),
    },
    calendar: parts.map((part, i) => ({
      id: `part${i}`, range: [part.from, part.to], orient: vertical ? 'vertical' : 'horizontal', cellSize: cell, left: CAL.left, top: CAL.top + i * (7 * cell[1] + CAL.gap),
      itemStyle: { color: c.surface2, borderColor: c.surface, borderWidth: 2 }, splitLine: { show: false },
      dayLabel: { firstDay: FIRST_DAY[p.weekStart ?? 'monday'], nameMap: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], color: c.muted, fontFamily: c.font, fontSize: 10, margin: 8 },
      monthLabel: {
        show: !monthInCell, color: c.muted, fontFamily: c.font, fontSize: 11,
        formatter: (m: { nameMap: string; yyyy: string }) => (parts.length > 1 ? `${m.nameMap} ’${m.yyyy.slice(2)}` : m.nameMap),
      },
      yearLabel: { show: false },
    })),
    series: parts.map((part, i) => ({
      id: `part${i}`, type: 'heatmap', coordinateSystem: 'calendar', calendarIndex: i,
      itemStyle: { borderColor: c.surface, borderWidth: 2, borderRadius: 4 },
      emphasis: { itemStyle: { borderColor: c.text, borderWidth: 1 } },
      data: p.days.filter((d) => d.date >= part.from && d.date <= part.to).map((d) => {
        const v = clean(d.value)
        return {
          value: [d.date, v], pick: d.date, tip: calendarTip(d, p.format),
          label: { show: cell[0] >= 26, formatter: () => dayText(d.date), fontSize: 11, color: v ? inkOn(colorOf(stepOf(v))) : c.muted },
        }
      }),
    })),
  }
}

// ---- Shares: donut and treemap

export interface Share { key: string | null; name: string; value: number; color: string; share: number; partial: boolean; ofPriced: boolean }

/** Largest first, with everything past `limit` folded into one grey "Other" that cannot be opened. */
export function toShares(items: ShareItem[], limit: number, fallback: (i: number) => string, other: string): Share[] {
  const used = items.map((item) => ({ ...item, value: clean(item.value) })).filter((item) => item.value > 0)
  const names = uniqueNames(used.map((item) => item.name))
  const total = sum(used.map((item) => item.value))
  const ofPriced = used.some((item) => item.partial)
  const all: Share[] = used
    .map((item, i) => ({ key: item.key, name: names[i]!, value: item.value, color: item.color ?? fallback(i), share: item.value / total, partial: !!item.partial, ofPriced }))
    .sort((a, b) => b.value - a.value)
  if (all.length <= limit) return all
  const rest = all.slice(limit - 1)
  const value = sum(rest.map((s) => s.value))
  return [...all.slice(0, limit - 1), { key: null, name: `Other (${rest.length})`, value, color: other, share: value / total, partial: rest.some((s) => s.partial), ofPriced }]
}

export const shareTip = (s: Share, format: Format): Tip => ({
  title: s.name, rows: [{ value: amount(s.value, format, s.partial), color: s.color }], note: `${percent(s.share)} of the ${s.ofPriced ? 'priced ' : ''}total`,
})
const shareItem = (s: Share, format: Format) => ({ name: s.name, value: s.value, tip: shareTip(s, format), pick: s.key ?? undefined })

export const donutShares = (items: ShareItem[], c: Colors) => {
  const palette = PALETTE[c.theme]
  return toShares(items, 8, (i) => palette[i] ?? c.muted, c.muted)
}

/** Below this width the legend goes under the ring. */
export const isNarrow = (width: number) => width < 420

export function donutOption(shares: Share[], format: Format, c: Colors, width: number, partial = false): EChartsCoreOption {
  const byName = new Map(shares.map((s) => [s.name, s]))
  const narrow = isNarrow(width)
  const x = narrow ? width / 2 : Math.max(120, width * 0.28)
  const legendLeft = x + 130
  return {
    textStyle: { fontFamily: c.font },
    tooltip: tooltip(c),
    title: {
      text: format(sum(shares.map((s) => s.value))), subtext: partial ? 'Total, at least' : 'Total', left: x, top: 110, padding: 0, itemGap: 2, textAlign: 'center',
      textStyle: { color: c.text, fontFamily: c.font, fontSize: 18, fontWeight: 600 }, subtextStyle: { color: c.muted, fontFamily: c.font, fontSize: 11 },
    },
    legend: legend(c, {
      type: 'plain', selectedMode: false, orient: 'vertical', data: shares.map((s) => s.name),
      ...(narrow ? { left: 8, top: 260 } : { left: legendLeft, top: 'middle' }),
      formatter: (name: string) => `${percent(byName.get(name)?.share ?? 0)}  ${name}`,
      textStyle: { color: c.muted, fontFamily: c.font, fontSize: 12, width: (narrow ? width : width - legendLeft) - 32, overflow: 'truncate' },
    }),
    series: [{
      id: 'share', type: 'pie', radius: [74, 110], center: [x, 125], label: { show: false }, labelLine: { show: false },
      itemStyle: { borderColor: c.surface, borderWidth: shares.length > 1 ? 2 : 0, borderRadius: shares.length > 1 ? 4 : 0 },
      emphasis: { scaleSize: 4 },
      data: shares.map((s) => ({ ...shareItem(s, format), itemStyle: { color: s.color } })),
    }],
  }
}

/** Boxes without a colour of their own are shaded by value; the square root keeps mid-sized ones apart from tiny ones. */
export function treemapShares(items: ShareItem[], c: Colors): Share[] {
  const ramp = RAMP[c.theme]
  const most = Math.max(...items.map((item) => clean(item.value)))
  const shade = (n: number) => ramp[Math.round(Math.sqrt(clean(n) / most) * (ramp.length - 1))] ?? c.accent
  return toShares(items.map((item) => ({ ...item, color: item.color ?? shade(item.value) })), 30, () => c.accent, c.muted)
}

export const treemapHeight = (shares: Share[]) => (shares.length > 1 ? 320 : 160)

export function treemapOption(shares: Share[], format: Format, c: Colors, width: number): EChartsCoreOption {
  // A cut-off amount reads as a different amount, so it is only printed where it is sure to fit.
  const label = (s: Share) => {
    const side = Math.sqrt((s.share * width * treemapHeight(shares)) / 1.8)
    const value = amount(s.value, format, s.partial)
    const fits = (text: string) => side > text.length * 7 + 14
    const share = percent(s.share)
    const text = fits(`${value} · ${share}`) ? `${value} · ${share}` : fits(value) && side > 60 ? `${value}\n${share}` : fits(value) && side > 40 ? value : ''
    // Folder names often start the same, so a long one keeps its end.
    const room = Math.max(6, Math.floor((side - 14) / 7))
    const name = s.name.length > room ? `…${s.name.slice(1 - room)}` : s.name
    return text ? `${name}\n${text}` : side > 32 ? name : ''
  }
  return {
    textStyle: { fontFamily: c.font },
    tooltip: tooltip(c),
    series: [{
      id: 'share', type: 'treemap', left: 0, right: 0, top: 0, bottom: 0, roam: false, nodeClick: false, breadcrumb: { show: false },
      itemStyle: { gapWidth: 2, borderWidth: 0, borderColor: c.surface },
      data: shares.map((s) => ({
        ...shareItem(s, format),
        itemStyle: { color: s.color, borderRadius: 4 },
        label: { color: inkOn(s.color), fontSize: 12, lineHeight: 16, overflow: 'truncate', formatter: () => label(s) },
      })),
    }],
  }
}

// ---- Sankey

export interface Flow { nodes: { id: string; name: string; color?: string; depth: number; value: number }[]; links: SankeyChartProps['links'] }

/** Keeps only what ECharts can lay out: known nodes, positive values, and no loops, which would make it throw. */
export function cleanFlow(nodes: SankeyChartProps['nodes'], links: SankeyChartProps['links']): Flow {
  const byId = new Map<string, SankeyChartProps['nodes'][number]>()
  for (const n of nodes) if (!byId.has(n.id)) byId.set(n.id, n)
  const targets = new Map<string, Map<string, number>>()
  const reaches = (from: string, to: string): boolean => from === to || [...(targets.get(from)?.keys() ?? [])].some((next) => reaches(next, to))
  for (const { source, target, value } of links) {
    if (!clean(value) || !byId.has(source) || !byId.has(target) || reaches(target, source)) continue
    const out = targets.get(source) ?? new Map<string, number>()
    targets.set(source, out.set(target, (out.get(target) ?? 0) + value))
  }
  const kept = [...targets].flatMap(([source, out]) => [...out].map(([target, value]) => ({ source, target, value })))
  const depthOf = (id: string): number => Math.max(0, ...kept.filter((l) => l.target === id).map((l) => depthOf(l.source) + 1))
  const total = (id: string, end: 'source' | 'target') => sum(kept.filter((l) => l[end] === id).map((l) => l.value))
  return {
    links: kept,
    nodes: [...byId.values()]
      .filter((n) => kept.some((l) => l.source === n.id || l.target === n.id))
      .map((n) => ({ ...n, depth: depthOf(n.id), value: Math.max(total(n.id, 'source'), total(n.id, 'target')) })),
  }
}

export function sankeyHeight(flow: Flow): number {
  const perColumn = new Map<number, number>()
  for (const n of flow.nodes) perColumn.set(n.depth, (perColumn.get(n.depth) ?? 0) + 1)
  return Math.max(320, Math.max(0, ...perColumn.values()) * 32)
}

export function sankeyTips(flow: Flow, format: Format): { nodes: Tip[]; links: Tip[] } {
  const names = new Map(flow.nodes.map((n) => [n.id, n.name]))
  return {
    nodes: flow.nodes.map((n) => ({ title: n.name, rows: [{ value: format(n.value) }] })),
    links: flow.links.map((l) => ({ title: `${names.get(l.source)} → ${names.get(l.target)}`, rows: [{ value: format(l.value) }] })),
  }
}

export function sankeyOption(flow: Flow, format: Format, c: Colors, width: number): EChartsCoreOption {
  const tips = sankeyTips(flow, format)
  const last = Math.max(0, ...flow.nodes.map((n) => n.depth))
  return {
    textStyle: { fontFamily: c.font },
    tooltip: tooltip(c),
    series: [{
      id: 'flow', type: 'sankey', left: 4, right: 4, top: 8, bottom: 8, nodeWidth: 12, nodeGap: 18, draggable: false,
      emphasis: { focus: 'adjacency' }, lineStyle: { color: 'source', opacity: 0.28, curveness: 0.5 },
      data: flow.nodes.map((n, i) => ({
        name: n.id, pick: n.id, tip: tips.nodes[i], itemStyle: { color: n.color ?? c.muted, borderWidth: 0, borderRadius: 2 },
        label: {
          formatter: () => n.name, position: n.depth === last ? 'left' : 'right', color: c.text, textBorderColor: c.surface, textBorderWidth: 3, fontFamily: c.font, fontSize: 12,
          width: Math.max(70, width / (last + 1) - 40), overflow: 'truncate',
        },
      })),
      links: flow.links.map((l, i) => ({ ...l, tip: tips.links[i] })),
    }],
  }
}

// ---- Scatter

/** Sessions differ by factors of thousands. A log axis spreads them out when the spread is that large. */
export function needsLog(values: number[]): boolean {
  const used = values.map(clean).filter(Boolean)
  return used.length > 1 && Math.max(...used) / Math.min(...used) > 100
}

export const scatterTip = (p: ScatterChartProps['points'][number], xFormat: Format, yFormat: Format): Tip => ({
  title: p.name,
  rows: [{ value: valueText(p.y, yFormat), color: p.color }, { value: valueText(p.x, xFormat) }],
  note: [p.group, p.date].filter(Boolean).join(', '),
})

export function scatterOption({ points, xFormat, yFormat }: Pick<ScatterChartProps, 'points' | 'xFormat' | 'yFormat'>, c: Colors): EChartsCoreOption {
  const groups = new Map<string, ScatterChartProps['points']>()
  for (const p of points) {
    const group = groups.get(p.group)
    if (group) group.push(p)
    else groups.set(p.group, [p])
  }
  const axis = (values: number[], format: Format) => {
    const log = needsLog(values)
    // Zero has no place on a log axis; such points sit on its lower edge.
    const floor = log ? 10 ** Math.floor(Math.log10(Math.min(...values.map(clean).filter(Boolean)))) : 0
    return { place: (n: number) => Math.max(floor, clean(n)), option: valueAxis(c, format, log ? { type: 'log', min: floor } : {}), log }
  }
  const x = axis(points.map((p) => p.x), xFormat)
  const y = axis(points.map((p) => p.y), yFormat)
  const many = groups.size > 1
  const note = x.log || y.log
  const data = (list: ScatterChartProps['points']) => list.map((p) => ({
    id: p.id, value: [x.place(p.x), y.place(p.y)], pick: p.id, tip: scatterTip(p, xFormat, yFormat),
  }))
  return {
    textStyle: { fontFamily: c.font },
    tooltip: tooltip(c),
    legend: legend(c, { show: many, data: [...groups.keys()] }),
    title: {
      show: note, text: 'Each step on a stretched axis is 10 times the last.', left: 0, bottom: 0, padding: 0,
      textStyle: { color: c.muted, fontFamily: c.font, fontSize: 11, fontWeight: 400 },
    },
    grid: { ...KEEP_LABELS, left: 4, right: 24, top: many ? 40 : 16, bottom: note ? 26 : 4 },
    xAxis: { ...x.option, axisLine: { show: true, lineStyle: { color: c.border } } },
    yAxis: y.option,
    series: [...groups].flatMap(([group, list]) => [
      {
        id: `${group} dot`, name: group, type: 'scatter', z: 3, symbolSize: 11, color: list[0]!.color,
        itemStyle: { borderColor: c.surface, borderWidth: 1.5 },
        data: data(list).map((d, i) => {
          const { color, y: value } = list[i]!
          return { ...d, itemStyle: clean(value) ? { color } : { color: c.surface, borderColor: color } }
        }),
      },
      // Invisible larger twin, so a small dot is easy to hit. The shared name lets the legend hide both.
      { id: `${group} hit`, name: group, type: 'scatter', z: 1, symbolSize: 26, itemStyle: { color: 'rgba(0,0,0,0)' }, emphasis: { disabled: true }, data: data(list) },
    ]),
  }
}

// ---- Gauge

export function gaugeTexts({ value, max, label, format, level, partial }: Omit<GaugeChartProps, 'theme'>) {
  const share = max > 0 && Number.isFinite(value) ? Math.max(0, value) / max : null
  return {
    fill: share === null ? 0 : Math.min(1, share),
    value: amount(value, format, partial),
    detail: share === null ? 'No limit set' : `${partial ? 'at least ' : ''}${percent(limitShare(share))} of ${format(max)}`,
    label,
    status: { ok: '', warn: '▲ Close to the limit', over: '▲ Over the limit' }[level],
  }
}

const gaugeRadius = (width: number) => Math.max(20, Math.min(120, width / 2 - 8))
export const gaugeHeight = (width: number) => Math.round(gaugeRadius(width) * 1.4) + 22

export function gaugeOption(p: Omit<GaugeChartProps, 'theme'>, c: Colors, width: number): EChartsCoreOption {
  const t = gaugeTexts(p)
  const color = { ok: c.accent, warn: c.warn, over: c.bad }[p.level]
  const radius = gaugeRadius(width)
  const text = (size: number, fill: string, weight = 400) => ({ fontSize: size, color: fill, fontWeight: weight, fontFamily: c.font, lineHeight: size + 7 })
  return {
    textStyle: { fontFamily: c.font },
    series: [{
      id: 'gauge', type: 'gauge', center: ['50%', radius + 8], radius, startAngle: 200, endAngle: -20, min: 0, max: 1, silent: true,
      progress: { show: t.fill > 0, width: 14, roundCap: true, itemStyle: { color } },
      axisLine: { roundCap: true, lineStyle: { width: 14, color: [[1, withAlpha(color, 0.18)]] } },
      pointer: { show: false }, axisTick: { show: false }, splitLine: { show: false }, axisLabel: { show: false }, title: { show: false },
      detail: {
        offsetCenter: [0, 0], width: radius * 1.5, overflow: 'truncate',
        formatter: () => [`{value|${t.value}}`, `{detail|${t.detail}}`, t.status && `{status|${t.status}}`].filter(Boolean).join('\n'),
        rich: { value: text(t.value.length > 14 ? 16 : t.value.length > 10 ? 18 : 24, c.text, 600), detail: text(12, c.muted), status: text(12, c.text, 600) },
      },
      data: [{ value: t.fill }],
    }],
  }
}

// ---- Block timeline

interface TimedBlock { id: string; from: number; to: number; value: number; kind: 'Finished' | 'Active now' | 'Over the limit'; selected: boolean; tip: Tip }

export function timedBlocks(
  { blocks, limit, format, timezone, selected }: Pick<BlockTimelineProps, 'blocks' | 'limit' | 'format' | 'timezone' | 'selected'>,
): TimedBlock[] {
  const time = timeLabel(timezone ?? browserZone())
  return blocks
    .map((b) => ({ ...b, value: clean(b.value), from: Date.parse(b.start), to: Date.parse(b.end) }))
    .filter((b) => b.to > b.from)
    .sort((a, b) => a.from - b.from)
    .map(({ id, from, to, value, active }) => {
      const kind = limit && value > limit ? 'Over the limit' : active ? 'Active now' : 'Finished'
      const tip: Tip = { title: `${time(from)} to ${time(to)}`, rows: [{ value: valueText(value, format) }] }
      const notes = [id === selected && 'Selected', active && 'Active now', limit && value > 0 && `${percent(value / limit)} of the ${format(limit)} limit`].filter(Boolean)
      if (notes.length) tip.note = notes.join(', ')
      return { id, from, to, value, kind, selected: id === selected, tip }
    })
}

export function timelineOption(
  blocks: TimedBlock[], limit: number | null, format: Format, c: Colors, width: number, timezone = browserZone(),
): EChartsCoreOption {
  const colors = { Finished: withAlpha(c.accent, 0.75), 'Active now': c.accent, 'Over the limit': c.bad }
  const kinds = (Object.keys(colors) as TimedBlock['kind'][]).filter((k) => blocks.some((b) => b.kind === k))
  const byKind = new Map(kinds.map((k) => [k, blocks.filter((b) => b.kind === k)]))
  const end = Math.max(...blocks.map((b) => b.to))
  const start = Math.min(end - DAY, ...blocks.map((b) => b.from))
  const ticks = timeTicks(start, end, timezone, Math.max(2, Math.floor(width / 90)))
  const limitLabel = limit ? `Limit ${format(limit)}` : ''
  const labels = new Map(ticks.map((t) => [t.at, t.label]))
  return {
    textStyle: { fontFamily: c.font },
    tooltip: tooltip(c),
    legend: legend(c, { show: kinds.length > 1, data: kinds }),
    grid: { ...KEEP_LABELS, left: 4, right: 16 + limitLabel.length * 6.5, top: kinds.length > 1 ? 48 : 24, bottom: 4 },
    xAxis: {
      type: 'value', min: start, max: end, axisLine: { lineStyle: { color: c.border } }, axisTick: { show: false }, splitLine: { show: false },
      // ECharts only knows the browser's zone and UTC, so the ticks are placed here.
      axisLabel: axisText(c, { customValues: ticks.map((t) => t.at), formatter: (at: number) => labels.get(at) ?? '' }),
    },
    yAxis: valueAxis(c, format, { max: (v: { max: number }) => (limit && limit >= v.max ? limit * 1.1 : null) }),
    series: [
      ...kinds.map((kind) => ({
        id: kind, name: kind, type: 'custom', itemStyle: { color: colors[kind] }, encode: { x: [0, 1], y: 2 },
        data: byKind.get(kind)!.map((b) => ({ id: b.id, value: [b.from, b.to, b.value], pick: b.id, tip: b.tip })),
        renderItem: (params: { dataIndex: number; coordSys: { y: number; height: number } }, api: { value(i: number): number; coord(v: number[]): number[]; visual(k: string): string }) => {
          const [x0, y] = api.coord([api.value(0), api.value(2)]) as [number, number]
          const [x1, base] = api.coord([api.value(1), 0]) as [number, number]
          const w = Math.max(3, x1 - x0 - 1)
          const selected = byKind.get(kind)?.[params.dataIndex]?.selected
          const mid = x0 + w / 2
          return {
            type: 'group',
            children: [
              // Full-height target: short or thin blocks are still easy to hit.
              { type: 'rect', shape: { x: x0, y: params.coordSys.y, width: Math.max(6, w), height: params.coordSys.height }, style: { fill: 'rgba(0,0,0,0)' } },
              { type: 'rect', shape: { x: x0, y, width: w, height: base - y, r: [Math.min(4, w / 2), Math.min(4, w / 2), 0, 0] }, style: { fill: api.visual('color'), ...(selected && { stroke: c.text, lineWidth: 2 }) } },
              ...(selected ? [{ type: 'polygon', shape: { points: [[mid - 6, y - 13], [mid + 6, y - 13], [mid, y - 5]] }, style: { fill: c.text } }] : []),
            ],
          }
        },
      })),
      ...(limit
        ? [{
            id: 'limit', type: 'line', data: [[start, limit]], symbol: 'none', silent: true, tooltip: { show: false },
            markLine: {
              silent: true, symbol: 'none', animation: false, data: [{ yAxis: limit }], lineStyle: { color: c.muted, width: 1.5, type: [6, 4] },
              label: { position: 'end', color: c.text, fontFamily: c.font, fontSize: 11, formatter: () => limitLabel },
            },
          }]
        : []),
    ],
  }
}
