import { useCallback, useMemo, useState } from 'react'
import type { EChartsType } from 'echarts/core'
import { toCsv } from '../lib/csv.ts'
import { CardContext } from './EChart.tsx'
import type { ChartCardProps } from './types.ts'

function download(blob: Blob, name: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-')
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
}

/** The card's title with its charts below it, on the card's own background. */
function drawPng(title: string, charts: EChartsType[]): Promise<Blob | null> {
  const css = getComputedStyle(document.documentElement)
  const backgroundColor = css.getPropertyValue('--surface').trim() || '#edebe8'
  const images = charts.map((chart) => chart.renderToCanvas({ pixelRatio: 2, backgroundColor }))
  const [pad, head] = [32, 72]
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(...images.map((i) => i.width)) + pad * 2
  canvas.height = head + images.reduce((h, i) => h + i.height + pad, 0)
  const pen = canvas.getContext('2d')!
  pen.fillStyle = backgroundColor
  pen.fillRect(0, 0, canvas.width, canvas.height)
  pen.fillStyle = css.getPropertyValue('--text').trim() || '#34312d'
  pen.font = `600 32px ${getComputedStyle(document.body).fontFamily}`
  pen.fillText(title, pad, 48, canvas.width - pad * 2)
  let y = head
  for (const image of images) {
    pen.drawImage(image, pad, y)
    y += image.height + pad
  }
  return new Promise((resolve) => canvas.toBlob(resolve))
}

/** A table with many thousands of rows would freeze the page. */
const MAX_ROWS = 1000

const cellText = (cell: string | number) => (typeof cell === 'number' ? cell.toLocaleString('en-US', { maximumFractionDigits: 4 }) : cell)

export function ChartCard({ title, caption, children, table, fileName, actions, emptyText }: ChartCardProps) {
  const [charts, setCharts] = useState<EChartsType[]>([])
  const [wantsTable, setWantsTable] = useState(false)
  const asTable = wantsTable && !!table
  const register = useCallback((chart: EChartsType) => {
    setCharts((list) => [...list, chart])
    return () => setCharts((list) => list.filter((c) => c !== chart))
  }, [])
  const context = useMemo(() => ({ title, register, emptyText }), [title, register, emptyText])

  // Spreadsheets can add up 1234.5, but not "$1,234.50".
  const csvCell = (cell: string | number) => (typeof cell === 'string' && /^\$[\d,]+(\.\d+)?$/.test(cell) ? Number(cell.replace(/[$,]/g, '')) : cell)
  const saveCsv = () => download(new Blob([toCsv(table!.headers, table!.rows.map((row) => row.map(csvCell)))], { type: 'text/csv;charset=utf-8' }), `${fileName}.csv`)
  const savePng = async () => {
    const blob = await drawPng(title, charts)
    if (blob) download(blob, `${fileName}.png`)
  }

  return (
    <section className="chart-card" aria-label={title}>
      <header className="chart-head">
        <div className="chart-heading">
          <h2 className="chart-title">{title}</h2>
          <p className="chart-caption">{caption}</p>
        </div>
        <div className="chart-actions">
          {actions}
          {table && (
            <button type="button" className="chart-button" aria-pressed={asTable} aria-label={`Show ${title} as a table`} onClick={() => setWantsTable(!asTable)}>
              Table
            </button>
          )}
          {table && <button type="button" className="chart-button" aria-label={`Download ${title} as CSV`} onClick={saveCsv}>CSV</button>}
          {charts.length > 0 && !asTable && (
            <button type="button" className="chart-button" aria-label={`Download ${title} as PNG`} onClick={savePng}>PNG</button>
          )}
        </div>
      </header>
      {/* Stays mounted behind the table, so the zoom survives. */}
      <div hidden={asTable}><CardContext value={context}>{children}</CardContext></div>
      {asTable && (
        <div className="chart-table-scroll" tabIndex={0} role="region" aria-label={`${title} table`}>
          <table className="chart-table">
            <thead><tr>{table.headers.map((h, i) => <th key={i} scope="col" className={typeof table.rows[0]?.[i] === 'number' ? 'chart-number' : undefined}>{h}</th>)}</tr></thead>
            <tbody>
              {table.rows.slice(0, MAX_ROWS).map((row, r) => (
                <tr key={r}>{row.map((cell, i) => <td key={i} className={typeof cell === 'number' ? 'chart-number' : undefined}>{cellText(cell)}</td>)}</tr>
              ))}
            </tbody>
          </table>
          {table.rows.length > MAX_ROWS && <p className="chart-note">Showing the first 1,000 of {table.rows.length.toLocaleString('en-US')} rows. Download the CSV for all of them.</p>}
          {!table.rows.length && <div className="chart-empty">Nothing to show for this selection.</div>}
        </div>
      )}
    </section>
  )
}
