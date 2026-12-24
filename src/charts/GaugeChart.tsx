import { useCallback } from 'react'
import { EChart } from './EChart.tsx'
import { gaugeHeight, gaugeOption, gaugeTexts } from './options.ts'
import type { Colors } from './theme.ts'
import type { GaugeChartProps } from './types.ts'

export function GaugeChart({ value, max, label, format, level, theme, partial }: GaugeChartProps) {
  const build = useCallback((c: Colors, width: number) => gaugeOption({ value, max, label, format, level, partial }, c, width), [value, max, label, format, level, partial])
  const t = gaugeTexts({ value, max, label, format, level, partial })
  return (
    <div className="chart-gauge">
      <EChart build={build} height={gaugeHeight} theme={theme} empty={false} label={[label, t.value, t.detail, t.status.slice(2)].filter(Boolean).join(', ')} />
      <div className="chart-gauge-label" aria-hidden="true">{label}</div>
    </div>
  )
}
