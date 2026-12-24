import { useCallback, useMemo } from 'react'
import { EChart } from './EChart.tsx'
import { shareTip, treemapHeight, treemapOption, treemapShares } from './options.ts'
import type { Item } from './options.ts'
import { defaultColors } from './theme.ts'
import type { Colors } from './theme.ts'
import { tipText } from './tip.ts'
import type { TreemapChartProps } from './types.ts'

export function TreemapChart({ items, format, theme, onSelect }: TreemapChartProps) {
  const build = useCallback((c: Colors, width: number) => treemapOption(treemapShares(items, c), format, c, width), [items, format])
  const shares = useMemo(() => treemapShares(items, defaultColors(theme)), [items, theme])
  return (
    <EChart
      build={build} height={treemapHeight(shares)} theme={theme} empty={!shares.length}
      label={`Treemap, larger means more: ${shares.slice(0, 3).map((s) => `${s.name} ${s.partial ? 'at least ' : ''}${format(s.value)}`).join(', ')}`}
      onItemClick={onSelect && ((data) => { const { pick } = data as Item; if (pick) onSelect(pick) })}
      nav={{
        count: shares.length,
        target: (i) => ({ seriesIndex: 0, dataIndex: i + 1 }), // 0 is the invisible root
        text: (i) => tipText(shareTip(shares[i]!, format)),
        select: onSelect && ((i) => { const key = shares[i]!.key; if (key !== null) onSelect(key) }),
      }}
    />
  )
}
