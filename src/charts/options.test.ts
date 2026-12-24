import * as echarts from 'echarts/core'
import { BarChart, CustomChart, HeatmapChart, SankeyChart } from 'echarts/charts'
import { CalendarComponent, GridComponent, LegendComponent, TooltipComponent, VisualMapComponent } from 'echarts/components'
import { SVGRenderer } from 'echarts/renderers'
import { describe, expect, it } from 'vitest'
import {
  CALENDAR_DAYS, axisNames, calendarLayout, calendarOption, calendarSteps, cleanFlow, donutOption, donutShares, gaugeOption, gaugeTexts, makeZoom, needsLog, positioned,
  resolveZoom, sankeyHeight, sankeyOption, sankeyTips, scatterOption, scatterTip, timedBlocks, timelineOption, shareTip, toShares, treemapOption,
  treemapShares, trendOption, trendTip, uniqueNames,
} from './options.ts'
import { RAMP, defaultColors, inkOn } from './theme.ts'
import { tipText } from './tip.ts'
import { timeTicks } from './zone.ts'

echarts.use([BarChart, CustomChart, GridComponent, LegendComponent, HeatmapChart, SankeyChart, CalendarComponent, TooltipComponent, VisualMapComponent, SVGRenderer])
const c = defaultColors('light')
const usd = (n: number) => `$${n}`
const any = (v: unknown) => v as any
const draw = (option: echarts.EChartsCoreOption) => {
  const chart = echarts.init(null, null, { renderer: 'svg', ssr: true, width: 800, height: 400 })
  chart.setOption({ ...option, animation: false })
  const svg = chart.renderToSVGString()
  chart.dispose()
  return svg
}

describe('trend', () => {
  const labels = ['a', 'b', 'c', 'd']
  const series = [{ name: 'X', color: '#111111', values: [1, 2, 0, 4] }, { name: 'X', color: '#222222', values: [0, 5, 0, NaN] }]

  it('keeps series with the same name apart and stacks them', () => {
    const o = any(trendOption({ labels, series, kind: 'area', format: usd }, c, null))
    expect(o.series.map((s: any) => s.name)).toEqual(['X', 'X (2)'])
    expect(o.series.every((s: any) => s.stack === 'all' && s.type === 'line')).toBe(true)
    expect(o.series[1].data).toEqual([0, 5, 0, 0])
    expect(uniqueNames(['A', 'A', 'A (2)'])).toEqual(['A', 'A (2)', 'A (2) (2)'])
  })
  it('uses bars for a single period and rounds only the top of a stack', () => {
    expect(any(trendOption({ labels: ['a'], series, kind: 'area', format: usd }, c, null)).series[0].type).toBe('bar')
    const o = any(trendOption({ labels, series, kind: 'bar', format: usd }, c, null))
    expect(o.series[0].data[1].itemStyle.borderRadius).toBe(0)
    expect(o.series[1].data[1].itemStyle.borderRadius).toEqual([4, 4, 0, 0])
    expect(o.series[0].data[3].itemStyle.borderRadius).toEqual([4, 4, 0, 0])
  })
  it('lists every series with a total, and never shows zero as a price', () => {
    expect(tipText(trendTip(labels, series, usd, 1))).toBe('b, X (2) $5, X $2, Total $7')
    expect(tipText(trendTip(labels, series, usd, 2))).toBe('c, No value')
  })
  it('says when a total is a minimum', () => {
    expect(tipText(trendTip(labels, series, usd, 1, [false, true]))).toBe('b, X (2) $5, X $2, Total, at least $7')
    expect(tipText(trendTip(labels, series, usd, 0, [true]))).toBe('a, X $1, Total, at least $1')
    expect(tipText(trendTip(labels, series, usd, 2, [false, false, true]))).toBe('c, No price')
  })
  it('drops a year that every axis label shares', () => {
    expect(axisNames(['Dec 1, 2026', 'Dec 2, 2026'])).toEqual(['Dec 1', 'Dec 2'])
    expect(axisNames(['Nov 30 – Dec 6, 2026', 'Dec 7 – 13, 2026'])).toEqual(['Nov 30 – Dec 6', 'Dec 7 – 13'])
    expect(axisNames(['Dec 31, 2025', 'Jan 1, 2026'])).toEqual(['Dec 31, 2025', 'Jan 1, 2026'])
    expect(axisNames(['December 2026', 'x'])).toEqual(['December 2026', 'x'])
  })
  it('stacks in the given order after series change places, appear or go', () => {
    const chart = echarts.init(null, null, { renderer: 'svg', ssr: true, width: 800, height: 400 })
    const s = (name: string) => ({ name, color: '#111111', values: [1, 1] })
    for (const names of [['A', 'B', 'C', 'D'], ['C', 'A'], ['D', 'C', 'B', 'E', 'A'], ['B'], ['E', 'B', 'A']]) {
      const o = trendOption({ labels: ['a', 'b'], series: names.map(s), kind: 'bar', format: usd }, c, null)
      chart.setOption({ ...o, series: positioned(any(o).series) }, { replaceMerge: ['series', 'calendar'] })
      expect(any(chart).getModel().getSeries().map((m: any) => m.name)).toEqual(names)
    }
    chart.dispose()
  })
  it('keeps the zoom on the same labels when data moves on, and drops it when they are gone', () => {
    const zoom = makeZoom(labels, 3, 1)
    expect(resolveZoom(labels, zoom)).toEqual([1, 3])
    expect(resolveZoom(['b', 'c', 'd', 'e'], zoom)).toEqual([0, 2])
    expect(resolveZoom(['c', 'd', 'e'], zoom)).toBeNull()
    expect(makeZoom(labels, 2, 2)).toBeNull()
    expect(any(trendOption({ labels, series, kind: 'bar', format: usd }, c, zoom)).dataZoom[0]).toMatchObject({ startValue: 1, endValue: 3 })
  })
})

describe('calendar', () => {
  const run = (n: number, from = '2026-01-01') =>
    Array.from({ length: n }, (_, i) => ({ date: new Date(Date.parse(from) + i * 86_400_000).toISOString().slice(0, 10), value: i }))

  it('splits long ranges by year, and further when narrow', () => {
    expect(calendarLayout(run(30), 800).parts).toHaveLength(1)
    expect(calendarLayout(run(365), 900).parts).toHaveLength(1)
    expect(calendarLayout(run(700), 900).parts).toHaveLength(2)
    expect(calendarLayout(run(365), 450).parts).toHaveLength(2)
  })
  it('names only the outer legend steps when all of them would not fit', () => {
    const named = (width: number) =>
      any(calendarOption({ days: run(45), format: (n) => `$${n}000.00` }, c, width)).visualMap.pieces.map((x: any) => Boolean(x.label.trim()))
    expect(named(800)).toEqual([true, true, true, true, true])
    expect(named(300)).toEqual([true, false, false, false, true])
  })
  it('puts every day in exactly one part', () => {
    const days = run(800)
    const o = any(calendarOption({ days, format: usd }, c, 500))
    expect(o.series.flatMap((s: any) => s.data)).toHaveLength(800)
  })
  it('makes ordered steps that one huge day cannot flatten', () => {
    expect(calendarSteps([1, 2, 3, 4, 5000].map((value) => ({ date: '', value })))).toHaveLength(5)
    expect(calendarSteps([{ date: '', value: 7 }])).toEqual([{ min: 7, max: 7 }])
    expect(calendarSteps([{ date: '', value: 0 }])).toEqual([])
  })
  it('renders a single day and leap day', () => {
    expect(draw(calendarOption({ days: [{ date: '2028-02-29', value: 3 }], format: usd }, c, 800))).toContain('<svg')
  })
})

describe('calendar week start', () => {
  // 2026-02-01 is a Sunday
  const days = Array.from({ length: 49 }, (_, i) => ({ date: new Date(Date.UTC(2026, 1, 1 + i)).toISOString().slice(0, 10), value: i + 1 }))
  const rows = (weekStart?: 'monday' | 'sunday' | 'saturday') => {
    const chart = echarts.init(null, null, { renderer: 'svg', ssr: true, width: 800, height: 300 })
    chart.setOption({ ...calendarOption({ days, format: usd, weekStart }, c, 800), animation: false })
    const { cell } = calendarLayout(days, 800, weekStart)
    const at = (date: string) => (chart as any).convertToPixel({ calendarIndex: 0 }, date) as number[]
    const row = (date: string) => Math.round((at(date)[1]! - 26 - cell[1] / 2) / cell[1])
    // Day names as drawn, top to bottom
    const names = [...chart.renderToSVGString().matchAll(/<text[^>]*? y="([\d.]+)"[^>]*>(Sun|Mon|Tue|Wed|Thu|Fri|Sat)</g)]
      .sort((a, b) => Number(a[1]) - Number(b[1])).map((m) => m[2])
    const result = { sat: row('2026-02-07'), sun: row('2026-02-08'), mon: row('2026-02-09'), names }
    chart.dispose()
    return result
  }
  it('moves both the days and their labels', () => {
    expect(rows()).toMatchObject({ mon: 0, sat: 5, sun: 6, names: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] })
    expect(rows('sunday')).toMatchObject({ sun: 0, mon: 1, sat: 6, names: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] })
    expect(rows('saturday')).toMatchObject({ sat: 0, sun: 1, mon: 2, names: ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'] })
  })
  it('lays a short range out like a wall calendar that fills the card', () => {
    for (const [n, weekStart, col] of [[7, 'monday', 6], [30, 'sunday', 0], [30, 'saturday', 1]] as const) {
      const short = days.slice(0, n)
      const { cell, vertical } = calendarLayout(short, 560, weekStart)
      expect(vertical).toBe(true)
      expect(cell[0] * 7).toBeGreaterThan(560 * 0.8)
      const chart = echarts.init(null, null, { renderer: 'svg', ssr: true, width: 560, height: 400 })
      chart.setOption({ ...calendarOption({ days: short, format: usd, weekStart }, c, 560), animation: false })
      const [x] = (chart as any).convertToPixel({ calendarIndex: 0 }, '2026-02-01') as number[]
      expect(Math.round((x! - 44 - cell[0] / 2) / cell[0])).toBe(col)
      chart.dispose()
    }
    expect(calendarLayout(days, 560).vertical).toBe(false)
  })
  it('counts the week columns from the chosen day', () => {
    const wide = (weekStart: 'monday' | 'sunday') => calendarLayout(days, 52 + 280, weekStart).cell[0]
    expect(wide('sunday')).toBe(40) // seven full weeks
    expect(wide('monday')).toBe(35) // Sunday the 1st needs an eighth column
  })
})

describe('shares', () => {
  const items = Array.from({ length: 40 }, (_, i) => ({ key: `k${i}`, name: `Item ${i}`, value: i + 1 }))

  it('folds a long tail into Other without losing value', () => {
    const shares = donutShares(items, c)
    expect(shares).toHaveLength(8)
    expect(shares.at(-1)).toMatchObject({ key: null, name: 'Other (33)' })
    expect(shares.reduce((a, s) => a + s.value, 0)).toBe(820)
    expect(treemapShares(items, c)).toHaveLength(30)
  })
  it('drops empty items and handles one item and none', () => {
    expect(toShares([{ key: 'a', name: 'A', value: 0 }, { key: 'b', name: 'B', value: 2 }], 8, () => 'red', 'grey')).toMatchObject([
      { key: 'b', name: 'B', value: 2, color: 'red', share: 1 },
    ])
    expect(donutShares([], c)).toEqual([])
  })
  it('gives items with the same name their own key', () => {
    const shares = donutShares([{ key: 'a', name: 'N', value: 2 }, { key: 'b', name: 'N', value: 1 }], c)
    const o = any(donutOption(shares, usd, c, 600))
    expect(o.series[0].data.map((d: any) => [d.name, d.pick])).toEqual([['N', 'a'], ['N (2)', 'b']])
    expect(any(treemapOption(shares, usd, c, 600)).series[0].data[1].pick).toBe('b')
  })
  it('prints treemap amounts only where they fit', () => {
    const data = any(treemapOption(treemapShares(items, c), () => '$1,234.56', c, 700)).series[0].data
    expect(data[0].label.formatter()).toContain('$1,234.56')
    expect(data.at(-2).label.formatter()).not.toContain('$')
  })
  it('says "at least" for values with unpriced usage, also inside Other', () => {
    const shares = treemapShares([{ key: 'a', name: 'A', value: 4.27, partial: true }, { key: 'b', name: 'B', value: 1 }], c)
    expect(tipText(shareTip(shares[0]!, usd))).toBe('A, at least $4.27, 81% of the priced total')
    expect(any(treemapOption(shares, usd, c, 700)).series[0].data[0].label.formatter()).toContain('at least $4.27')
    expect(tipText(shareTip(shares[1]!, usd))).toBe('B, $1, 19% of the priced total')
    expect(donutShares(items.map((x) => ({ ...x, partial: x.key === 'k0' })), c).at(-1)!.partial).toBe(true)
  })
  it('shades treemap boxes by value and prints their share, legibly in both themes', () => {
    const data = any(treemapOption(treemapShares(items, c), usd, c, 1200)).series[0].data
    expect(data[0].itemStyle.color).toBe(RAMP.light.at(-1))
    expect(new Set(data.map((d: any) => d.itemStyle.color)).size).toBeGreaterThan(3)
    expect(data[0].label.formatter()).toBe('Item 39\n$40 · 4.9%')
    const light = (hex: string) => {
      const [x, y, z] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number]
      return 0.2126 * x + 0.7152 * y + 0.0722 * z + 0.05
    }
    for (const fill of [...RAMP.light, ...RAMP.dark]) {
      const [a, b] = [light(fill), light(inkOn(fill))]
      expect(Math.max(a, b) / Math.min(a, b), fill).toBeGreaterThanOrEqual(4.5)
    }
  })
  it('centres the donut total on the ring', () => {
    const o = any(donutOption(donutShares(items, c), usd, c, 600))
    expect([o.title.left, o.title.padding]).toEqual([o.series[0].center[0], 0])
  })
  it('chooses legible label ink', () => {
    expect(inkOn('#0f4a96')).toBe('#ffffff')
    expect(inkOn('#f2a600')).toBe('#0b0b0b')
  })
})

describe('sankey', () => {
  const node = (id: string, name = id) => ({ id, name })

  it('draws nodes that share a display name', () => {
    const flow = cleanFlow([node('a', 'Same'), node('b', 'Same')], [{ source: 'a', target: 'b', value: 1 }])
    const o = sankeyOption(flow, usd, c, 800)
    expect(any(o).series[0].data.map((d: any) => [d.name, d.pick])).toEqual([['a', 'a'], ['b', 'b']])
    expect(draw(o).match(/>Same</g)).toHaveLength(2)
    expect(tipText(sankeyTips(flow, usd).links[0]!)).toBe('Same → Same, $1')
  })
  it('labels every node, however small, without overlap', () => {
    const targets = [['in', 60], ['out', 30], ['read', 99999], ['other', 1]] as const
    const flow = cleanFlow([node('a'), ...targets.map(([id]) => node(id))], targets.map(([target, value]) => ({ source: 'a', target, value })))
    const svg = draw(sankeyOption(flow, usd, c, 800))
    const ys = targets.map(([id]) => Number(new RegExp(`translate\\([\\d.]+ ([\\d.]+)\\)[^>]*>${id}<`).exec(svg)?.[1])).sort((a, b) => a - b)
    expect(ys.every((y, i) => !i || y - ys[i - 1]! >= 16), String(ys)).toBe(true)
  })
  it('survives loops, unknown nodes, repeated ids, bad values and nothing at all', () => {
    const flow = cleanFlow([node('a'), node('a'), node('b'), node('unused')], [
      { source: 'a', target: 'b', value: 1 }, { source: 'a', target: 'b', value: 2 }, { source: 'b', target: 'a', value: 1 },
      { source: 'a', target: 'a', value: 1 }, { source: 'a', target: 'ghost', value: 1 }, { source: 'a', target: 'b', value: NaN },
    ])
    expect(flow.links).toEqual([{ source: 'a', target: 'b', value: 3 }])
    expect(flow.nodes.map((n) => [n.id, n.depth, n.value])).toEqual([['a', 0, 3], ['b', 1, 3]])
    expect(draw(sankeyOption(flow, usd, c, 800))).toContain('<svg')
    expect(draw(sankeyOption(cleanFlow([], []), usd, c, 800))).toContain('<svg')
    expect(sankeyHeight(cleanFlow([], []))).toBe(320)
  })
})

describe('scatter', () => {
  const p = (id: string, x: number, y: number) => ({ id, name: 'S', group: 'G', color: '#257de0', x, y, date: '2026-01-02' })
  it('uses a log axis only for a wide spread and keeps zero on its edge', () => {
    expect(needsLog([1, 50, 0])).toBe(false)
    expect(needsLog([1, 5000])).toBe(true)
    const o = any(scatterOption({ points: [p('a', 20, 0.02), p('b', 90000, 50), p('c', 500, 0)], xFormat: String, yFormat: usd }, c))
    expect([o.xAxis.type, o.xAxis.min, o.yAxis.min]).toEqual(['log', 10, 0.01])
    expect(o.series[0].data[2].value).toEqual([500, 0.01])
    expect(tipText(scatterTip(p('c', 500, 0), String, usd))).toBe('S, No value, 500, G, 2026-01-02')
  })
})

describe('gauge', () => {
  const g = (value: number, max: number) => ({ value, max, label: 'L', format: usd, level: 'over' as const })
  it('caps the arc but reports the real share', () => {
    expect(gaugeTexts(g(18000, 100))).toMatchObject({ fill: 1, value: '$18000', detail: '18,000% of $100' })
    expect(any(gaugeOption(g(18000, 100), c, 300)).series[0].data).toEqual([{ value: 1 }])
  })
  it('says "at least" when some usage has no price', () => {
    expect(gaugeTexts({ ...g(40, 100), partial: true })).toMatchObject({ value: 'at least $40', detail: 'at least 40% of $100' })
  })
  it('does not round up to a warning level', () => {
    expect(gaugeTexts(g(79.7, 100)).detail).toBe('79% of $100')
    expect(gaugeTexts(g(99.8, 100)).detail).toBe('99% of $100')
    expect(gaugeTexts(g(80, 100)).detail).toBe('80% of $100')
  })
  it('handles a missing limit', () => {
    expect(gaugeTexts(g(5, 0))).toMatchObject({ fill: 0, detail: 'No limit set' })
  })
})

describe('timeline', () => {
  const b = (id: string, start: string, value: number, active = false) =>
    ({ id, start, end: new Date(Date.parse(start) + 5 * 3_600_000).toISOString(), value, active })
  it('sorts blocks, marks those over the limit and drops unreadable times', () => {
    const blocks = [b('z', '2026-03-02T00:00:00Z', 50, true), b('a', '2026-03-01T00:00:00Z', 200), { ...b('bad', '2026-03-01T00:00:00Z', 1), start: '?' }]
    const timed = timedBlocks({ blocks, limit: 100, format: usd })
    expect(timed.map((t) => [t.id, t.kind])).toEqual([['a', 'Over the limit'], ['z', 'Active now']])
    expect(timed[0]!.tip.note).toBe('200% of the $100 limit')
    const o = any(timelineOption(timed, 100, usd, c, 800))
    expect(o.series.map((s: any) => s.id)).toEqual(['Active now', 'Over the limit', 'limit'])
  })
  it('marks the selected block with a shape and in words, and keeps the limit label clear of the bars', () => {
    const blocks = [b('a', '2026-03-01T00:00:00Z', 50), b('z', '2026-03-02T00:00:00Z', 60)]
    const of = (selected?: string) => {
      const timed = timedBlocks({ blocks, limit: 100, format: usd, selected })
      return { timed, svg: draw(timelineOption(timed, null, usd, c, 800)) }
    }
    expect(of('z').timed.map((t) => t.tip.note)).toEqual(['50% of the $100 limit', 'Selected, 60% of the $100 limit'])
    expect(of('z').svg.match(/<(path|polygon)/g)!.length).toBeGreaterThan(of().svg.match(/<(path|polygon)/g)!.length)
    const o = any(timelineOption(of().timed, 100, usd, c, 800))
    expect(o.series.at(-1).markLine.label.position).toBe('end')
    expect(o.grid.right).toBeGreaterThan(50)
  })
  it('shows at least a day around a single block', () => {
    const o = any(timelineOption(timedBlocks({ blocks: [b('a', '2026-03-01T00:00:00Z', 1)], limit: null, format: usd }), null, usd, c, 800))
    expect(o.xAxis.max - o.xAxis.min).toBe(86_400_000)
    expect(o.series).toHaveLength(1)
  })

  const iso = (list: { at: number }[]) => list.map((t) => new Date(t.at).toISOString())
  const range = (from: string, to: string, tz: string, most = 8) => timeTicks(Date.parse(from), Date.parse(to), tz, most)

  it('puts day ticks on midnight in the given zone, also with half-hour offsets', () => {
    const ticks = range('2026-03-01T00:00:00Z', '2026-03-05T00:00:00Z', 'Asia/Kolkata')
    expect(iso(ticks)).toEqual(['2026-03-01T18:30:00.000Z', '2026-03-02T18:30:00.000Z', '2026-03-03T18:30:00.000Z', '2026-03-04T18:30:00.000Z'])
    expect(ticks.map((t) => t.label)).toEqual(['Mar 2', 'Mar 3', 'Mar 4', 'Mar 5'])
    expect(iso(range('2026-01-01T00:00:00Z', '2026-01-04T12:00:00Z', 'Asia/Kathmandu', 4))[0]).toBe('2026-01-01T18:15:00.000Z')
  })
  it('stays on local midnight when clocks change', () => {
    // New York: 23-hour day on 8 March, 25-hour day on 1 November 2026
    expect(iso(range('2026-03-07T00:00:00Z', '2026-03-11T00:00:00Z', 'America/New_York'))).toEqual([
      '2026-03-07T05:00:00.000Z', '2026-03-08T05:00:00.000Z', '2026-03-09T04:00:00.000Z', '2026-03-10T04:00:00.000Z'])
    expect(iso(range('2026-10-31T00:00:00Z', '2026-11-04T00:00:00Z', 'America/New_York'))).toEqual([
      '2026-10-31T04:00:00.000Z', '2026-11-01T04:00:00.000Z', '2026-11-02T05:00:00.000Z', '2026-11-03T05:00:00.000Z'])
    // Half-hour change at Lord Howe Island, 5 April 2026
    expect(iso(range('2026-04-03T00:00:00Z', '2026-04-07T00:00:00Z', 'Australia/Lord_Howe'))).toEqual([
      '2026-04-03T13:00:00.000Z', '2026-04-04T13:00:00.000Z', '2026-04-05T13:30:00.000Z', '2026-04-06T13:30:00.000Z'])
  })
  it('uses the first moment of a day that has no midnight', () => {
    // Havana skips 00:00-01:00 on 8 March 2026
    const ticks = range('2026-03-07T00:00:00Z', '2026-03-11T00:00:00Z', 'America/Havana')
    expect(iso(ticks)[1]).toBe('2026-03-08T05:00:00.000Z')
    expect(ticks.map((t) => t.label)).toEqual(['Mar 7', 'Mar 8', 'Mar 9', 'Mar 10'])
  })
  it('shows hours for a short range, in order across a clock change', () => {
    const ticks = range('2026-03-08T04:00:00Z', '2026-03-09T04:00:00Z', 'America/New_York')
    expect(ticks.map((t) => t.label)).toEqual(['Mar 8', '3 AM', '6 AM', '9 AM', '12 PM', '3 PM', '6 PM', '9 PM', 'Mar 9'])
    expect(ticks.every((t, i) => !i || t.at > ticks[i - 1]!.at)).toBe(true)
    expect(range('2026-03-01T10:00:00Z', '2026-03-02T10:00:00Z', 'Asia/Kolkata').every((t) => new Date(t.at).getUTCMinutes() === 30)).toBe(true)
  })
  it('keeps the number of ticks readable for any range', () => {
    for (const days of [1, 2, 3, 10, 45, 200, 900]) {
      const n = timeTicks(Date.UTC(2026, 0, 1), Date.UTC(2026, 0, 1 + days), 'Asia/Kolkata', 8).length
      expect(n).toBeGreaterThan(1)
      expect(n).toBeLessThanOrEqual(9)
    }
  })
  it('uses the zone in tooltips and on the drawn axis', () => {
    const blocks = [b('a', '2026-03-01T20:00:00Z', 5), b('b', '2026-03-05T20:00:00Z', 5)]
    const timed = timedBlocks({ blocks, limit: null, format: usd, timezone: 'Asia/Kolkata' })
    expect(timed[0]!.tip.title).toBe('Mar 2, 1:30 AM to Mar 2, 6:30 AM')
    const svg = draw(timelineOption(timed, null, usd, c, 800, 'Asia/Kolkata'))
    for (const label of ['Mar 3', 'Mar 4', 'Mar 5', 'Mar 6']) expect(svg).toContain(`>${label}<`)
  })
})

describe('thousands of items', () => {
  const N = 20_000
  const dates = Array.from({ length: N }, (_, i) => new Date(Date.UTC(1972, 0, 1 + i)).toISOString().slice(0, 10))
  const values = dates.map((_, i) => i % 97)
  const timed = (f: () => void) => { const t = performance.now(); f(); return performance.now() - t }

  it('draws bars as an area once they would be thinner than a pixel or two', () => {
    const o = any(trendOption({ labels: dates, series: [{ name: 'A', color: '#111111', values }], kind: 'bar', format: usd }, c, null))
    expect(o.series[0].type).toBe('line')
  })
  it('limits the calendar to its latest days', () => {
    const { parts } = calendarLayout(dates.slice(-CALENDAR_DAYS).map((date) => ({ date, value: 1 })), 400)
    expect(parts.length).toBeLessThanOrEqual(13)
  })
  it('builds options without quadratic work', () => {
    const start = Date.UTC(2020, 0, 1)
    const at = (i: number) => new Date(start + i * 6 * 3_600_000).toISOString()
    const blocks = dates.map((_, i) => ({ id: `b${i}`, start: at(i), end: at(i + 1), value: i % 50, active: false }))
    const points = dates.map((date, i) => ({ id: `${i}`, name: 'S', group: `g${i % 3}`, color: '#111111', x: i + 1, y: i + 1, date }))
    expect(timed(() => {
      const o = any(trendOption({ labels: dates, series: [{ name: 'A', color: '#111111', values }], kind: 'area', format: usd }, c, null))
      dates.forEach((d, i) => o.xAxis.axisLabel.formatter(d, i))
    })).toBeLessThan(1000)
    expect(timed(() => scatterOption({ points, xFormat: String, yFormat: usd }, c))).toBeLessThan(1000)
    expect(timed(() => draw(timelineOption(timedBlocks({ blocks, limit: 40, format: usd }), 40, usd, c, 800)))).toBeLessThan(40_000) // generous: takes 20 s when the PC is busy
  }, 60_000)
})

describe('wall calendar', () => {
  it('names the month in its first square', () => {
    const days = Array.from({ length: 30 }, (_, i) => ({ date: new Date(Date.UTC(2026, 10, 26 + i)).toISOString().slice(0, 10), value: 1 }))
    const o = any(calendarOption({ days, format: usd }, c, 700))
    const texts = o.series[0].data.map((d: any) => d.label.formatter())
    expect([texts[0], texts[1], texts[5], texts[6]]).toEqual(['Nov 26', '27', 'Dec 1', '2'])
    expect(o.calendar[0].monthLabel.show).toBe(false)
  })
})
