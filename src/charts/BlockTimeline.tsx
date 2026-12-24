import { useCallback, useMemo } from 'react'
import { EChart } from './EChart.tsx'
import { timedBlocks, timelineOption } from './options.ts'
import type { Item } from './options.ts'
import type { Colors } from './theme.ts'
import { tipText } from './tip.ts'
import type { BlockTimelineProps } from './types.ts'

export function BlockTimeline({ blocks, limit, format, theme, onSelect, timezone, selected }: BlockTimelineProps) {
  const timed = useMemo(() => timedBlocks({ blocks, limit, format, timezone, selected }), [blocks, limit, format, timezone, selected])
  const build = useCallback((c: Colors, width: number) => timelineOption(timed, limit, format, c, width, timezone), [timed, limit, format, timezone])
  return (
    <EChart
      build={build} height={280} theme={theme} empty={!timed.length}
      label={`Timeline of ${timed.length} blocks${limit ? `, limit ${format(limit)}` : ''}`}
      onItemClick={onSelect && ((data) => onSelect((data as Item).pick))}
      nav={{
        count: timed.length,
        target: (i) => {
          const kinds = (['Finished', 'Active now', 'Over the limit'] as const).filter((k) => timed.some((b) => b.kind === k))
          const b = timed[i]!
          return { seriesIndex: kinds.indexOf(b.kind), dataIndex: timed.filter((o) => o.kind === b.kind).indexOf(b) }
        },
        text: (i) => tipText(timed[i]!.tip),
        select: onSelect && ((i) => onSelect(timed[i]!.id)),
      }}
    />
  )
}
