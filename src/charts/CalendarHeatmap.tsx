import { useCallback, useMemo } from 'react'
import { EChart } from './EChart.tsx'
import { CALENDAR_DAYS, calendarLayout, calendarOption, calendarTip } from './options.ts'
import type { Item } from './options.ts'
import type { Colors } from './theme.ts'
import { tipText } from './tip.ts'
import type { CalendarHeatmapProps } from './types.ts'

export function CalendarHeatmap({ days, format, theme, onSelect, weekStart }: CalendarHeatmapProps) {
  const sorted = useMemo(() => days.toSorted((a, b) => (a.date < b.date ? -1 : 1)).slice(-CALENDAR_DAYS), [days])
  const build = useCallback((c: Colors, width: number) => calendarOption({ days: sorted, format, weekStart }, c, width), [sorted, format, weekStart])
  const height = (width: number) => calendarLayout(sorted, width, weekStart).height
  return (
    <EChart
      build={build} height={height} theme={theme} empty={!sorted.some((d) => d.value > 0)}
      label={`Calendar from ${sorted[0]?.date} to ${sorted.at(-1)?.date}; darker or stronger colour means more`}
      onItemClick={onSelect && ((data) => onSelect((data as Item).pick))}
      nav={{
        count: sorted.length,
        target: (i, width) => {
          const { date } = sorted[i]!
          const { parts } = calendarLayout(sorted, width, weekStart)
          const part = parts.findIndex((p) => date <= p.to)
          return { seriesIndex: part, dataIndex: sorted.filter((d) => d.date >= parts[part]!.from).findIndex((d) => d.date === date) }
        },
        text: (i) => tipText(calendarTip(sorted[i]!, format)),
        select: onSelect && ((i) => onSelect(sorted[i]!.date)),
      }}
    >
      {days.length > sorted.length && <p className="chart-note">Showing the latest {sorted.length.toLocaleString('en-US')} days.</p>}
    </EChart>
  )
}
