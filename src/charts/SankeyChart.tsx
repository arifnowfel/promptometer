import { useCallback, useMemo } from 'react'
import { EChart } from './EChart.tsx'
import { cleanFlow, sankeyHeight, sankeyOption, sankeyTips } from './options.ts'
import type { Item } from './options.ts'
import type { Colors } from './theme.ts'
import { tipText } from './tip.ts'
import type { SankeyChartProps } from './types.ts'

export function SankeyChart({ nodes, links, format, theme, onSelect }: SankeyChartProps) {
  const flow = useMemo(() => cleanFlow(nodes, links), [nodes, links])
  const build = useCallback((c: Colors, width: number) => sankeyOption(flow, format, c, width), [flow, format])
  return (
    <EChart
      build={build} height={sankeyHeight(flow)} theme={theme} empty={!flow.links.length}
      label={`Flow chart with ${flow.nodes.length} items and ${flow.links.length} connections`}
      onItemClick={onSelect && ((data) => { const { pick } = data as Partial<Item>; if (pick) onSelect(pick) })} // bands have no pick
      nav={{
        count: flow.nodes.length,
        target: (i) => ({ seriesIndex: 0, dataIndex: i }),
        text: (i) => tipText(sankeyTips(flow, format).nodes[i]!),
        select: onSelect && ((i) => onSelect(flow.nodes[i]!.id)),
      }}
    />
  )
}
