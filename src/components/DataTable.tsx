import { Fragment, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { toCsv } from '../lib/csv.ts'
import { costCell, Cost } from './ui.tsx'
import { formatTokens } from '../lib/money.ts'
import type { Totals } from '../lib/money.ts'

export interface Column<T> {
  key: string
  label: string
  /** used for sorting, and for the cell and CSV unless those are given */
  value(row: T): string | number
  cell?(row: T): ReactNode
  csv?(row: T): string | number
  numeric?: boolean
}

interface Props<T> {
  /** read out by screen readers */
  label: string
  rows: T[]
  columns: Column<T>[]
  rowKey(row: T): string
  initialSort: { key: string; down: boolean }
  /** without extension; must not hold a private name */
  fileName: string
  expand?(row: T): ReactNode
  expandLabel?(row: T): string
  /** keeps the sort and the number of rows outside the table, so they outlast it */
  view?: readonly [TableView | null, (view: TableView) => void]
}
export interface TableView { sort: { key: string; down: boolean }; shown: number }

const PAGE = 50
/** Session 2 comes before Session 10. */
const collator = new Intl.Collator('en-US', { numeric: true })

export function DataTable<T>({ label, rows, columns, rowKey, initialSort, fileName, expand, expandLabel, view }: Props<T>) {
  const own = useState<TableView | null>(null)
  const [saved, setView] = view ?? own
  const { sort, shown } = saved ?? { sort: initialSort, shown: PAGE }
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())

  const sorted = useMemo(() => {
    const column = columns.find((c) => c.key === sort.key) ?? columns[0]!
    const keyed = rows.map((row) => ({ row, value: column.value(row) }))
    keyed.sort((a, b) =>
      typeof a.value === 'number' && typeof b.value === 'number' ? a.value - b.value : collator.compare(String(a.value), String(b.value)))
    if (sort.down) keyed.reverse()
    return keyed.map((k) => k.row)
  }, [rows, columns, sort])

  const toggle = (key: string) => setOpen((old) => {
    const next = new Set(old)
    if (!next.delete(key)) next.add(key)
    return next
  })

  const download = () => {
    const csv = toCsv(columns.map((c) => c.label), sorted.map((row) => columns.map((c) => (c.csv ?? c.value)(row))))
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `${fileName}.csv`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return (
    <div className="table-block">
      <div className="table-scroll">
        <table aria-label={label}>
          <thead>
            <tr>
              {expand && <th className="narrow"><span className="sr-only">Details</span></th>}
              {columns.map((c) => {
                const active = sort.key === c.key
                return (
                  <th key={c.key} className={c.numeric ? 'num' : undefined}
                    aria-sort={active ? (sort.down ? 'descending' : 'ascending') : undefined}>
                    <button type="button" onClick={() => setView({ sort: { key: c.key, down: active ? !sort.down : Boolean(c.numeric) }, shown })}>
                      {c.label}<span className="sort-mark" aria-hidden="true">{active ? (sort.down ? '▾' : '▴') : ''}</span>
                    </button>
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {sorted.slice(0, shown).map((row) => {
              const key = rowKey(row)
              const isOpen = open.has(key)
              return (
                <Fragment key={key}>
                  <tr>
                    {expand && (
                      <td className="narrow">
                        <button type="button" className="expander" aria-expanded={isOpen}
                          aria-label={expandLabel?.(row) ?? 'Show details'} onClick={() => toggle(key)}>
                          {isOpen ? '−' : '+'}
                        </button>
                      </td>
                    )}
                    {columns.map((c) => (
                      <td key={c.key} className={c.numeric ? 'num' : undefined}>{c.cell ? c.cell(row) : c.value(row)}</td>
                    ))}
                  </tr>
                  {expand && isOpen && <tr className="expanded"><td colSpan={columns.length + 1}>{expand(row)}</td></tr>}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      </div>
      <div className="table-foot">
        <span>{sorted.length > shown ? `Showing ${shown} of ${sorted.length.toLocaleString('en-US')} rows` : `${sorted.length.toLocaleString('en-US')} ${sorted.length === 1 ? 'row' : 'rows'}`}</span>
        {sorted.length > shown && (
          <button type="button" className="button small" onClick={() => setView({ sort, shown: shown + PAGE })}>Show {Math.min(PAGE, sorted.length - shown)} more</button>
        )}
        <button type="button" className="button small push" onClick={download} disabled={sorted.length === 0}>Download CSV</button>
      </div>
    </div>
  )
}

/** Cost and token columns shared by every table. Rows without a price sort below $0. */
export function usageColumns<T>(totals: (row: T) => Totals, split = false): Column<T>[] {
  const count = (key: 'tokens' | 'input' | 'output' | 'cacheCreate' | 'cacheRead', label: string): Column<T> => ({
    key, label, numeric: true,
    value: (row) => totals(row)[key],
    cell: (row) => <span title={totals(row)[key].toLocaleString('en-US')}>{formatTokens(totals(row)[key])}</span>,
  })
  return [
    ...(split
      ? [count('input', 'Input'), count('output', 'Output'), count('cacheCreate', 'Cache written'), count('cacheRead', 'Cache read')]
      : []),
    count('tokens', 'Tokens'),
    {
      key: 'cost', label: 'Estimated API cost', numeric: true,
      value: (row) => { const t = totals(row); return t.cost === 0 && t.unpricedTokens > 0 ? -1 : t.cost },
      cell: (row) => <Cost of={totals(row)} />,
      csv: (row) => costCell(totals(row)),
    },
  ]
}
