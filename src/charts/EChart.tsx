import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import * as echarts from 'echarts/core'
import type { EChartsCoreOption, EChartsType } from 'echarts/core'
import { BarChart, CustomChart, GaugeChart, HeatmapChart, LineChart, PieChart, SankeyChart, ScatterChart, TreemapChart } from 'echarts/charts'
import {
  CalendarComponent, DataZoomComponent, GridComponent, LegendComponent, MarkLineComponent, TitleComponent, TooltipComponent,
  VisualMapComponent,
} from 'echarts/components'
import { LabelLayout, UniversalTransition } from 'echarts/features'
import { CanvasRenderer } from 'echarts/renderers'
import { positioned } from './options.ts'
import { useColors, useReducedMotion } from './theme.ts'
import type { Colors } from './theme.ts'
import type { ChartTheme } from './types.ts'
import './charts.css'

echarts.use([
  BarChart, CustomChart, GaugeChart, HeatmapChart, LineChart, PieChart, SankeyChart, ScatterChart, TreemapChart,
  CalendarComponent, DataZoomComponent, GridComponent, LegendComponent, MarkLineComponent, TitleComponent, TooltipComponent,
  VisualMapComponent, LabelLayout, UniversalTransition, CanvasRenderer,
])

export interface CardContextValue { title: string; register(chart: EChartsType): () => void; emptyText?: string }
/** Lets a ChartCard name the charts inside it and export them as PNG. */
export const CardContext = createContext<CardContextValue | null>(null)

/** Arrow-key reading: the same details as hovering. */
export interface ChartNav {
  count: number
  /** showTip target for item i */
  target(i: number, width: number): Record<string, unknown>
  text(i: number): string
  select?: (i: number) => void
}

export interface EChartProps {
  build: (colors: Colors, width: number) => EChartsCoreOption
  height: number | ((width: number) => number)
  theme: ChartTheme
  /** what the chart shows, for screen readers */
  label: string
  empty: boolean
  nav?: ChartNav
  /** data of the clicked item */
  onItemClick?: (data: unknown) => void
  onChart?: (chart: EChartsType | null) => void
  children?: ReactNode
}

export function EChart(props: EChartProps) {
  const card = useContext(CardContext)
  // Separate component, so that leaving the empty state creates a fresh chart.
  return props.empty
    ? <div className="chart-empty" role="status">{card?.emptyText ?? 'Nothing to show for this selection.'}</div>
    : <LiveChart {...props} />
}

function LiveChart({ build, height, theme, label, nav, onItemClick, onChart, children }: EChartProps) {
  const card = useContext(CardContext)
  const register = card?.register
  const colors = useColors(theme)
  const reduced = useReducedMotion()
  const box = useRef<HTMLDivElement>(null)
  const chart = useRef<EChartsType | null>(null)
  const callbacks = useRef({ onItemClick, onChart })
  const [width, setWidth] = useState(0)
  const [active, setActive] = useState(-1)
  const ready = width > 0

  useEffect(() => { callbacks.current = { onItemClick, onChart } })

  useEffect(() => {
    const observer = new ResizeObserver(() => {
      const w = box.current?.clientWidth ?? 0
      if (!w) return // hidden, for example behind the table view
      setWidth(w)
      chart.current?.resize()
    })
    observer.observe(box.current!)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!ready) return
    const instance = echarts.init(box.current!)
    chart.current = instance
    instance.on('click', (p) => callbacks.current.onItemClick?.(p.data))
    callbacks.current.onChart?.(instance)
    const unregister = register?.(instance)
    return () => {
      unregister?.()
      callbacks.current.onChart?.(null)
      chart.current = null
      instance.dispose()
    }
  }, [ready, register])

  const option = useMemo(() => (width ? build(colors, width) : null), [build, colors, width])
  useEffect(() => {
    if (!option) return
    // Merging keeps legend choices and moves marks instead of replaying the entry animation.
    const motion = { animation: !reduced, animationDuration: 500, animationDurationUpdate: 300 }
    chart.current?.setOption(
      // Also on each series, because some chart types have defaults of their own that win over the global ones.
      { ...option, ...motion, series: positioned(option.series as object[]).map((s) => ({ ...s, ...motion })) },
      { replaceMerge: ['series', 'calendar'] },
    )
  }, [option, reduced, ready, register])

  const onKeyDown = (e: KeyboardEvent) => {
    if (!nav?.count) return
    const at = Math.min(active, nav.count - 1)
    const next = { ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1, ArrowUp: at - 1, Home: 0, End: nav.count - 1 }[e.key]
    if (next !== undefined) {
      const i = Math.max(0, Math.min(nav.count - 1, next))
      setActive(i)
      chart.current?.dispatchAction({ type: 'showTip', ...nav.target(i, width) })
    } else if ((e.key === 'Enter' || e.key === ' ') && at >= 0 && nav.select) nav.select(at)
    else if (e.key === 'Escape') hide()
    else return
    e.preventDefault()
  }
  const hide = () => {
    setActive(-1)
    chart.current?.dispatchAction({ type: 'hideTip' })
    chart.current?.dispatchAction({ type: 'updateAxisPointer', currTrigger: 'leave' })
  }

  const name = [card?.title, label, nav && 'Use the arrow keys to read values.', nav?.select && 'Press Enter to open one.']
  return (
    <div className="chart-box">
      <div
        ref={box} className="chart-canvas" role="img" aria-label={name.filter(Boolean).join('. ').replaceAll('..', '.')}
        style={{ height: typeof height === 'number' ? height : height(width || 600) }}
        tabIndex={nav ? 0 : undefined} onKeyDown={onKeyDown} onBlur={nav && hide}
      />
      <div className="chart-sr" aria-live="polite">{nav && active >= 0 && active < nav.count ? nav.text(active) : ''}</div>
      {children}
    </div>
  )
}
