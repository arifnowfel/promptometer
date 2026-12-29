import { useMemo } from 'react'
import type { ReactNode } from 'react'
import type { DailyRow } from '../../shared/types.ts'
import { useApp } from '../state.tsx'
import { ChartCard, TrendChart } from '../charts/index.ts'
import { agentColor, agentName, modelColor } from '../lib/agents.ts'
import { periodLabel } from '../lib/dates.ts'
import type { PeriodUnit } from '../lib/dates.ts'
import { groupByModel, groupByPeriod, seriesBy } from '../lib/group.ts'
import type { Group } from '../lib/group.ts'
import { addTotals, cacheShare, formatCost, formatTokens, formatUsd } from '../lib/money.ts'
import type { Totals } from '../lib/money.ts'
import { expandToPeriods } from '../lib/select.ts'
import { DataTable, usageColumns } from './DataTable.tsx'
import type { Column } from './DataTable.tsx'
import { sessionScope } from './route.ts'
import { Cost, metricFormat, metricOf, metricText, noPriceText, percent, rangeLabel, SavedTag } from './ui.tsx'

const totalsOf = (g: Group) => g.totals

/** Opens the sessions last used in one day, week or month, for the agent, model or project of the current page. */
export function useOpenPeriod() {
  const { go, route, settings } = useApp()
  return (day: string, unit: PeriodUnit) =>
    go({ ...sessionScope(route), page: 'sessions', id: null, preset: 'custom', custom: expandToPeriods({ from: day, to: day }, unit, settings.weekStart) })
}

export function UsageTrend({ rows, title, caption, fileName, by, unit = 'day', actions }: {
  /** already filtered to whole periods */
  rows: DailyRow[]
  title: string
  caption: string
  fileName: string
  by: 'agent' | 'model'
  unit?: PeriodUnit
  actions?: ReactNode
}) {
  const { route: { metric }, range, settings: { weekStart }, theme, models } = useApp()
  const openPeriod = useOpenPeriod()
  const { periods, series } = useMemo(
    () => seriesBy(rows, unit, weekStart, by, metric, expandToPeriods(range, unit, weekStart)),
    [rows, unit, weekStart, by, metric, range],
  )
  const { labels, lines, table, partial } = useMemo(() => {
    const name = (key: string) => (by === 'agent' ? agentName(key) : key)
    const labels = periods.map((p) => periodLabel(p, unit))
    // The table can say "No price" where the chart can only draw nothing.
    const columns = series.map((s) => {
      if (metric === 'tokens') return s.values
      const own = by === 'agent' ? rows.filter((r) => r.agent === s.key) : rows.map((r) => ({ ...r, models: r.models.filter((m) => m.model === s.key) }))
      const cells = new Map(groupByPeriod(own, unit, weekStart).map((g) => [g.key, formatCost(g.totals)]))
      return periods.map((p) => cells.get(p) ?? formatUsd(0))
    })
    const totals = new Map(groupByPeriod(rows, unit, weekStart).map((g) => [g.key, g.totals]))
    return {
      labels,
      partial: metric === 'cost' ? periods.map((p) => (totals.get(p)?.unpricedTokens ?? 0) > 0) : undefined,
      lines: series.filter((s) => s.values.some((v) => v > 0)).map((s) => ({
        name: name(s.key), color: by === 'agent' ? agentColor(s.key, theme) : modelColor(s.key, theme, models), values: s.values,
      })),
      table: {
        headers: [unit[0]!.toUpperCase() + unit.slice(1), ...series.map((s) => name(s.key))],
        rows: labels.map((label, i) => [label, ...columns.map((c) => c[i] ?? 0)]),
      },
    }
  }, [periods, series, rows, unit, weekStart, by, metric, theme, models])
  return (
    <ChartCard title={title} caption={`${caption} Select a ${unit} to see its sessions.`} fileName={fileName} actions={actions}
      table={table} emptyText={noPriceText(addTotals(groupByModel(rows).map(totalsOf)), metric)}>
      <TrendChart labels={labels} kind={unit === 'day' && periods.length > 14 ? 'area' : 'bar'} format={metricFormat(metric)} theme={theme}
        series={lines} partial={partial}
        onSelect={(i) => { if (periods[i]) openPeriod(periods[i], unit) }} />
    </ChartCard>
  )
}

/** Largest-first bars with an exact figure on each row. */
export function BarList({ groups, href, name = (g) => g.key, color }: {
  groups: Group[]
  href(g: Group): string
  name?(g: Group): string
  color(g: Group): string
}) {
  const { route: { metric } } = useApp()
  const sorted = [...groups].sort((a, b) => metricOf(b.totals, metric) - metricOf(a.totals, metric) || b.totals.tokens - a.totals.tokens)
  const max = Math.max(...sorted.map((g) => metricOf(g.totals, metric)), 0)
  return (
    <ol className="bars">
      {sorted.map((g) => (
        <li key={g.key}>
          <a href={href(g)}>{name(g)}</a>
          <span className="bar-value">{metricText(g.totals, metric)}</span>
          <span className="bar" aria-hidden="true"><span style={{ width: `${max ? (metricOf(g.totals, metric) / max) * 100 : 0}%`, background: color(g) }} /></span>
        </li>
      ))}
    </ol>
  )
}

export function figuresFor(t: Totals) {
  const share = cacheShare(t)
  return [
    { label: 'Estimated API cost', value: <Cost of={t} /> },
    { label: 'Tokens', value: formatTokens(t.tokens), note: `${formatTokens(t.input)} input, ${formatTokens(t.output)} output` },
    { label: 'Read from cache', value: share === null ? 'None' : percent(share), note: 'Text the model had already seen, billed at a lower price' },
  ]
}

/** Average price actually paid across all token types; needs a price. */
const pricePerMillion = (t: Totals) => (t.tokens > 0 && t.unpricedTokens === 0 ? (t.cost / t.tokens) * 1e6 : -1)

export function ModelTable({ rows, fileName, label, compare = false }: {
  rows: Parameters<typeof groupByModel>[0]
  fileName: string
  label: string
  /** adds cache share and average price */
  compare?: boolean
}) {
  const { link } = useApp()
  const groups = useMemo(() => groupByModel(rows), [rows])
  const extra: Column<Group>[] = compare
    ? [
        {
          key: 'share', label: 'Read from cache', numeric: true,
          value: (g) => cacheShare(g.totals) ?? -1,
          cell: (g) => { const s = cacheShare(g.totals); return s === null ? 'None' : percent(s) },
          csv: (g) => { const s = cacheShare(g.totals); return s === null ? '' : Number(s.toFixed(4)) },
        },
        {
          key: 'rate', label: 'Cost per million tokens', numeric: true,
          value: (g) => pricePerMillion(g.totals),
          cell: (g) => (pricePerMillion(g.totals) < 0 ? 'No price' : formatUsd(pricePerMillion(g.totals))),
          csv: (g) => (pricePerMillion(g.totals) < 0 ? 'No price' : Number(pricePerMillion(g.totals).toFixed(4))),
        },
      ]
    : []
  const columns: Column<Group>[] = [
    { key: 'model', label: 'Model', value: (g) => g.key, cell: (g) => <a className="clip" title={g.key} href={link({ page: 'models', id: null, model: g.key })}>{g.key}</a> },
    ...usageColumns(totalsOf, true), ...extra,
  ]
  return <DataTable label={label} rows={groups} columns={columns} rowKey={(g) => g.key} initialSort={{ key: 'cost', down: true }} fileName={fileName} />
}

export function savedNote(rows: { fromHistory: boolean }[]) {
  return rows.some((r) => r.fromHistory)
    ? <p className="note">Rows marked <SavedTag /> include figures from Promptometer's own history, because the original logs are gone.</p>
    : null
}

export function NoUsage({ what = 'usage' }: { what?: string }) {
  const { askedRange, route, link } = useApp()
  const agent = route.page !== 'projects' && route.page !== 'blocks' ? route.agent : null
  return (
    <section className="message">
      <h2>No {what} in these dates</h2>
      <p>Nothing was recorded for {agent ? agentName(agent) : 'any agent'} from {rangeLabel(askedRange)}.</p>
      {route.preset !== 'all' ? <p><a className="button" href={link({ preset: 'all', custom: null })}>Show all time</a></p>
        : agent && <p><a className="button" href={link({ agent: null })}>Show all agents</a></p>}
    </section>
  )
}
