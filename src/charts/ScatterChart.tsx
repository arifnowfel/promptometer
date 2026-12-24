import { useCallback } from 'react'
import { EChart } from './EChart.tsx'
import { scatterOption, scatterTip } from './options.ts'
import type { Item } from './options.ts'
import type { Colors } from './theme.ts'
import { tipText } from './tip.ts'
import type { ScatterChartProps } from './types.ts'

export function ScatterChart({ points, xFormat, yFormat, theme, onSelect }: ScatterChartProps) {
  const build = useCallback((c: Colors) => scatterOption({ points, xFormat, yFormat }, c), [points, xFormat, yFormat])
  const groups = [...new Set(points.map((p) => p.group))]
  return (
    <EChart
      build={build} height={340} theme={theme} empty={!points.length}
      label={`Scatter chart with ${points.length} points`}
      onItemClick={onSelect && ((data) => onSelect((data as Item).pick))}
      nav={{
        count: points.length,
        target: (i) => {
          const p = points[i]!
          return { seriesIndex: groups.indexOf(p.group) * 2, dataIndex: points.filter((q) => q.group === p.group).indexOf(p) }
        },
        text: (i) => tipText(scatterTip(points[i]!, xFormat, yFormat)),
        select: onSelect && ((i) => onSelect(points[i]!.id)),
      }}
    />
  )
}
