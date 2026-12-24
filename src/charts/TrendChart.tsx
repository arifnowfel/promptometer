import { useCallback, useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import type { EChartsType } from 'echarts/core'
import { EChart } from './EChart.tsx'
import { makeZoom, resolveZoom, trendOption, trendTip } from './options.ts'
import type { Zoom } from './options.ts'
import type { Colors } from './theme.ts'
import { tipText } from './tip.ts'
import type { TrendChartProps } from './types.ts'

export function TrendChart({ labels, series, kind, format, theme, onSelect, partial }: TrendChartProps) {
  const [zoom, setZoom] = useState<Zoom | null>(null)
  const [band, setBand] = useState<{ left: number; width: number } | null>(null)
  const chart = useRef<EChartsType | null>(null)
  const start = useRef<number | null>(null)
  const dragging = band !== null
  const build = useCallback((c: Colors) => {
    const option = trendOption({ labels, series, kind, format, partial }, c, zoom)
    return { ...option, tooltip: { ...(option.tooltip as object), show: !dragging } }
  }, [labels, series, kind, format, partial, zoom, dragging])

  const shown = resolveZoom(labels, zoom)
  const [first, last] = shown ?? [0, labels.length - 1]
  const at = (e: PointerEvent) => {
    const box = e.currentTarget.getBoundingClientRect()
    return { x: e.clientX - box.left, y: e.clientY - box.top }
  }
  const indexAt = (x: number) => Math.max(first, Math.min(last, Math.round(Number(chart.current?.convertFromPixel({ xAxisIndex: 0 }, x)))))
  const cancel = () => { start.current = null; setBand(null) }

  const onPointerDown = (e: PointerEvent) => {
    const { x, y } = at(e)
    if (e.button === 0 && !(e.target as Element).closest('button') && chart.current?.containPixel('grid', [x, y])) start.current = x
  }
  const onPointerMove = (e: PointerEvent) => {
    if (start.current === null || e.pointerType === 'touch') return
    const { x } = at(e)
    if (!band && Math.abs(x - start.current) < 6) return
    if (!band) e.currentTarget.setPointerCapture(e.pointerId)
    const end = Math.max(0, Math.min(e.currentTarget.clientWidth, x))
    setBand({ left: Math.min(start.current, end), width: Math.abs(end - start.current) })
  }
  const onPointerUp = (e: PointerEvent) => {
    if (start.current === null) return
    const from = indexAt(start.current)
    const to = indexAt(at(e).x)
    if (!band) onSelect?.(to)
    else setZoom(makeZoom(labels, from, to) ?? zoom)
    cancel()
  }

  const names = series.map((s) => s.name)
  return (
    <div
      className={onSelect ? 'chart-trend chart-clickable' : 'chart-trend'}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={cancel}
    >
      <EChart
        build={build} height={320} theme={theme} empty={!labels.length || !series.some((s) => s.values.slice(0, labels.length).some((v) => v > 0))}
        label={`${kind === 'bar' ? 'Bar' : 'Area'} chart from ${labels[first]} to ${labels[last]}, showing ${names.slice(0, 5).join(', ')}${names.length > 5 ? ` and ${names.length - 5} more` : ''}`}
        onChart={(c) => { chart.current = c }}
        nav={{
          count: last - first + 1,
          target: (i) => ({ seriesIndex: 0, dataIndex: first + i }),
          text: (i) => tipText(trendTip(labels, series, format, first + i, partial)),
          select: onSelect && ((i) => onSelect(first + i)),
        }}
      >
        {band && <div className="chart-band" style={band} />}
        {shown && <button type="button" className="chart-button chart-reset" onClick={() => setZoom(null)}>Reset zoom</button>}
      </EChart>
    </div>
  )
}
