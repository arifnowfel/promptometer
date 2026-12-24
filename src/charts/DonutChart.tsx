import { useCallback, useMemo } from 'react'
import { EChart } from './EChart.tsx'
import { donutOption, donutShares, isNarrow, shareTip } from './options.ts'
import type { Item } from './options.ts'
import { defaultColors } from './theme.ts'
import type { Colors } from './theme.ts'
import { tipText } from './tip.ts'
import type { DonutChartProps } from './types.ts'

export function DonutChart({ items, format, theme, onSelect, partial }: DonutChartProps) {
  const build = useCallback((c: Colors, width: number) => donutOption(donutShares(items, c), format, c, width, partial), [items, format, partial])
  const shares = useMemo(() => donutShares(items, defaultColors(theme)), [items, theme])
  return (
    <EChart
      build={build} height={(width) => (isNarrow(width) ? 270 + shares.length * 27 : 250)} theme={theme} empty={!shares.length}
      label={`Ring chart: ${shares.slice(0, 3).map((s) => `${s.name} ${s.partial ? 'at least ' : ''}${format(s.value)}`).join(', ')}`}
      onItemClick={onSelect && ((data) => { const { pick } = data as Item; if (pick) onSelect(pick) })}
      nav={{
        count: shares.length,
        target: (i) => ({ seriesIndex: 0, dataIndex: i }),
        text: (i) => tipText(shareTip(shares[i]!, format)),
        select: onSelect && ((i) => { const key = shares[i]!.key; if (key !== null) onSelect(key) }),
      }}
    />
  )
}
