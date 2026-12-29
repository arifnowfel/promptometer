import type { ReactNode } from 'react'
import type { WeekStart } from '../../shared/types.ts'

export type Metric = 'cost' | 'tokens'
export type ChartTheme = 'light' | 'dark'
export type Format = (n: number) => string

export interface ChartTable { headers: string[]; rows: (string | number)[][] }

export interface ChartCardProps {
  title: string
  caption: string
  children: ReactNode
  /** enables the chart/table switch and the CSV button */
  table?: ChartTable
  /** without extension */
  fileName: string
  actions?: ReactNode
  /** why there is nothing to draw, when the card knows */
  emptyText?: string
}

export interface TrendSeries { name: string; color: string; values: number[] }
export interface TrendChartProps {
  labels: string[]
  series: TrendSeries[]
  kind: 'area' | 'bar'
  format: Format
  theme: ChartTheme
  /** one per label: true when some usage in that period has no price, so its total is a minimum */
  partial?: boolean[]
  /** index into labels */
  onSelect?: (index: number) => void
}

export interface CalendarDay { date: string; value: number }
export interface CalendarHeatmapProps {
  /** dates are YYYY-MM-DD */
  days: CalendarDay[]
  format: Format
  theme: ChartTheme
  onSelect?: (date: string) => void
  /** first row of the calendar; default 'monday' */
  weekStart?: WeekStart
}

export interface ShareItem {
  key: string
  name: string
  value: number
  color?: string
  /** some of it has no price, so the value is a minimum */
  partial?: boolean
}
export interface ShareChartProps {
  items: ShareItem[]
  format: Format
  theme: ChartTheme
  onSelect?: (key: string) => void
}
export interface DonutChartProps extends ShareChartProps {
  /** some usage has no price, so the total is a minimum */
  partial?: boolean
}
export type TreemapChartProps = ShareChartProps

export interface SankeyNode { id: string; name: string; color?: string }
export interface SankeyLink { source: string; target: string; value: number }
export interface SankeyChartProps {
  nodes: SankeyNode[]
  /** source and target are node ids */
  links: SankeyLink[]
  format: Format
  theme: ChartTheme
  /** called with the node id */
  onSelect?: (id: string) => void
}

export interface ScatterPoint {
  id: string
  name: string
  group: string
  color: string
  x: number
  y: number
  date: string
}
export interface ScatterChartProps {
  points: ScatterPoint[]
  xFormat: Format
  yFormat: Format
  theme: ChartTheme
  onSelect?: (id: string) => void
}

export interface GaugeChartProps {
  value: number
  max: number
  label: string
  format: Format
  level: 'ok' | 'warn' | 'over'
  /** some usage has no price, so the value is a minimum */
  partial?: boolean
  theme: ChartTheme
}

export interface TimelineBlock { id: string; start: string; end: string; value: number; active: boolean }
export interface BlockTimelineProps {
  /** start and end are ISO timestamps */
  blocks: TimelineBlock[]
  limit: number | null
  format: Format
  theme: ChartTheme
  onSelect?: (id: string) => void
  /** IANA name for axis and tooltip times; default is the browser's zone */
  timezone?: string
  /** id of the block to highlight */
  selected?: string | null
}
