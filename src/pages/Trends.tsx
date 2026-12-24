import { useMemo } from 'react'
import { useApp } from '../state.tsx'
import { agentColor, agentName, modelColor } from '../lib/agents.ts'
import { periodLabel, periodOf } from '../lib/dates.ts'
import type { PeriodUnit } from '../lib/dates.ts'
import { groupByAgent, groupByModel, groupByPeriod } from '../lib/group.ts'
import type { Group } from '../lib/group.ts'
import { addTotals } from '../lib/money.ts'
import { expandToPeriods, filterDaily } from '../lib/select.ts'
import { DataTable, usageColumns } from '../components/DataTable.tsx'
import type { Column } from '../components/DataTable.tsx'
import { BarList, NoUsage, savedNote, UsageTrend } from '../components/usage.tsx'
import { PageHead, Panel, rangeLabel, SavedTag, Segmented, unpricedNote } from '../components/ui.tsx'

const UNITS: [PeriodUnit, string][] = [['day', 'Daily'], ['week', 'Weekly'], ['month', 'Monthly']]
const NAMES = { day: 'Day', week: 'Week', month: 'Month' } as const
const REPORTS = { day: 'daily', week: 'weekly', month: 'monthly' } as const

export function Trends() {
  const { agentDaily, range, askedRange, settings, route: { metric, unit, by }, link, go, theme, models } = useApp()
  const { weekStart } = settings
  const whole = useMemo(() => expandToPeriods(range, unit, weekStart), [range, unit, weekStart])
  // Wholly outside the data, the nearest week or month must not stand in for the dates asked for.
  const outside = askedRange !== range
  const rows = useMemo(() => (outside ? [] : filterDaily(agentDaily, whole, null)), [agentDaily, whole, outside])
  const periods = useMemo(() => groupByPeriod(rows, unit, weekStart).filter((g) => g.totals.tokens > 0), [rows, unit, weekStart])
  const total = addTotals(periods.map((g) => g.totals))
  const widened = !outside && (whole.from !== range.from || whole.to !== range.to)

  const columns: Column<Group>[] = [
    { key: 'period', label: NAMES[unit], value: (g) => g.key, cell: (g) => <>{periodLabel(g.key, unit)} {g.fromHistory && <SavedTag />}</> },
    ...usageColumns<Group>((g) => g.totals, true),
  ]

  return (
    <>
      <PageHead title="Trends">
        How your use changes over time.
        {widened && ` Whole ${unit}s are shown, so this covers ${rangeLabel(whole)}.`}
      </PageHead>
      <div className="page-tools"><Segmented label="Group by" value={unit} options={UNITS} onChange={(unit) => go({ unit })} /></div>
      {rows.length === 0 ? <NoUsage /> : (
        <>
          <UsageTrend rows={rows} by={by} unit={unit} title={metric === 'cost' ? 'Estimated API cost over time' : 'Tokens over time'}
            caption={`Each ${unit}, split by ${by}.${unpricedNote(total, metric)}`} fileName={`usage-${REPORTS[unit]}`}
            actions={<Segmented label="Split by" value={by} options={[['agent', 'By agent'], ['model', 'By model']]} onChange={(by) => go({ by })} />} />
          <Panel title={`Every ${unit}`} note="Open a row to see which agents and models were used. Cache is text a model keeps so it does not have to read it again: writing to it costs a little extra, reading from it costs much less.">
            {savedNote(periods)}
            <DataTable key={unit} label={`Usage by ${unit}`} rows={periods} columns={columns} rowKey={(g) => g.key}
              initialSort={{ key: 'period', down: true }} fileName={`usage-${REPORTS[unit]}-table`}
              expandLabel={(g) => `Agents and models for ${periodLabel(g.key, unit)}`}
              expand={(g) => {
                const inside = rows.filter((r) => periodOf(r.date, unit, weekStart) === g.key)
                return (
                  <div className="halves">
                    <div><h3>Agents</h3><BarList groups={groupByAgent(inside)} name={(a) => agentName(a.key)} color={(a) => agentColor(a.key, theme)} href={(a) => link({ page: 'agents', id: a.key, agent: null })} /></div>
                    <div><h3>Models</h3><BarList groups={groupByModel(inside)} color={(m) => modelColor(m.key, theme, models)} href={(m) => link({ page: 'models', id: null, model: m.key })} /></div>
                  </div>
                )
              }} />
          </Panel>
        </>
      )}
    </>
  )
}
