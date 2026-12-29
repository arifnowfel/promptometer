import { useMemo } from 'react'
import type { DailyRow } from '../../shared/types.ts'
import { useApp } from '../state.tsx'
import { ChartCard, DonutChart } from '../charts/index.ts'
import { agentColor, agentName } from '../lib/agents.ts'
import { groupByAgent, groupByModel, groupByPeriod } from '../lib/group.ts'
import { addTotals, formatCost, formatTokens } from '../lib/money.ts'
import { filterDaily, filterSessions } from '../lib/select.ts'
import { SessionTable, UndatedNote } from '../components/SessionTable.tsx'
import { figuresFor, ModelTable, NoUsage, UsageTrend } from '../components/usage.tsx'
import { Cost, count, Figures, metricFormat, metricOf, noPriceText, PageHead, Panel, unpricedNote } from '../components/ui.tsx'

export function Agents() {
  const { route } = useApp()
  return route.id ? <AgentDetail id={route.id} /> : <AgentList />
}

function AgentList() {
  const { daily, route: { metric }, link, go, theme } = useApp()
  const groups = useMemo(() => groupByAgent(daily), [daily])
  const total = addTotals(groups.map((g) => g.totals))
  return (
    <>
      <PageHead title="Agents">The AI coding tools that left usage logs on this computer. Open one to see its models and sessions.</PageHead>
      {groups.length === 0 ? <NoUsage /> : (
        <>
          <ul className="agents">
            {groups.map((g) => {
              const rows = daily.filter((r) => r.agent === g.key)
              return (
                <li key={g.key}>
                  <a href={link({ page: 'agents', id: g.key, agent: null })}>
                    <span className="agent-name"><span className="swatch" style={{ background: agentColor(g.key, theme) }} />{agentName(g.key)}</span>
                    <span className="reading"><Cost of={g.totals} /></span>
                    <span className="note">{formatTokens(g.totals.tokens)} tokens, {count(groupByModel(rows).length, 'model')}</span>
                    <Spark rows={rows} color={agentColor(g.key, theme)} />
                  </a>
                </li>
              )
            })}
          </ul>
          <div className="halves">
            <UsageTrend rows={daily} by="agent" title="Agents day by day" fileName="agents-by-day" caption={`Which agent you used, and how much.${unpricedNote(total, metric)}`} />
            <ChartCard title={metric === 'cost' ? 'Share of cost' : 'Share of tokens'} fileName="agent-share"
              caption={`How your ${metric === 'cost' ? 'estimated API cost' : 'tokens'} divide${metric === 'cost' ? 's' : ''} between agents.${unpricedNote(total, metric)}`}
              table={{ headers: ['Agent', 'Tokens', 'Estimated API cost'], rows: groups.map((g) => [agentName(g.key), g.totals.tokens, formatCost(g.totals)]) }} emptyText={noPriceText(total, metric)}>
              <DonutChart theme={theme} partial={metric === 'cost' && total.unpricedTokens > 0} format={metricFormat(metric)} onSelect={(key) => go({ page: 'agents', id: key, agent: null })}
                items={groups.map((g) => ({ key: g.key, name: agentName(g.key), value: metricOf(g.totals, metric), partial: metric === 'cost' && g.totals.unpricedTokens > 0, color: agentColor(g.key, theme) }))} />
            </ChartCard>
          </div>
        </>
      )}
    </>
  )
}

/** Tiny bars per day; the exact figures are on the agent's page. */
function Spark({ rows, color }: { rows: DailyRow[]; color: string }) {
  const { range, settings: { weekStart }, route: { metric } } = useApp()
  const days = groupByPeriod(rows, 'day', weekStart, range)
  // With no prices at all, the bars show tokens instead of nothing.
  const shown = days.some((g) => g.totals.cost > 0) ? metric : 'tokens'
  const values = days.map((g) => metricOf(g.totals, shown))
  const max = Math.max(...values, 0) || 1
  return (
    <svg className="spark" viewBox={`0 0 ${values.length} 20`} preserveAspectRatio="none" aria-hidden="true">
      {values.map((v, i) => <rect key={i} x={i + 0.1} width="0.8" y={20 - (v / max) * 20} height={(v / max) * 20} fill={color} />)}
    </svg>
  )
}

function AgentDetail({ id }: { id: string }) {
  const { snapshot, range, tz, link, route: { metric, preset } } = useApp()
  const daily = useMemo(() => filterDaily(snapshot.daily, range, id), [snapshot, range, id])
  const sessions = useMemo(() => filterSessions(snapshot.sessions, range, id, tz, preset === 'all'), [snapshot, range, id, tz, preset])
  const undatedNote = <UndatedNote sessions={snapshot.sessions.filter((s) => s.agent === id)} />
  const total = addTotals(groupByAgent(daily).map((g) => g.totals))
  return (
    <>
      <PageHead title={agentName(id)} back={{ href: link({ id: null }), label: 'All agents' }} />
      {daily.length === 0 && sessions.length === 0
        ? <section className="message"><h2>No usage in these dates</h2><p>{agentName(id)} recorded nothing in the dates you selected. Try a longer date range.</p>{undatedNote}</section>
        : (
          <>
            <Figures items={[...figuresFor(total), { label: 'Sessions', value: sessions.length.toLocaleString('en-US'), note: 'Separate conversations' }]} />
            <UsageTrend rows={daily} by="model" title="Day by day" fileName={`${id}-by-day`} caption={`Use each day, split by model.${unpricedNote(total, metric)}`} />
            <Panel title="Models"><ModelTable rows={daily} label={`Models used by ${agentName(id)}`} fileName={`${id}-models`} /></Panel>
            <Panel title="Sessions" note="A session is one conversation with the agent. It is listed on the day it was last used.">
              {undatedNote}
              <SessionTable sessions={sessions} fileName={`${id}-sessions`} />
            </Panel>
          </>
        )}
    </>
  )
}
