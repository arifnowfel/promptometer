import { useMemo } from 'react'
import { useApp } from '../state.tsx'
import { ChartCard, TreemapChart, TrendChart } from '../charts/index.ts'
import { dayLabel, Figures, metricFormat, metricOf, noPriceText, PageHead, Panel, SavedTag, unpricedNote } from '../components/ui.tsx'
import { groupByPeriod, groupByProject } from '../lib/group.ts'
import type { Group } from '../lib/group.ts'
import { addTotals, formatCost } from '../lib/money.ts'
import { agentColor } from '../lib/agents.ts'
import { filterProjectDays, filterSessions } from '../lib/select.ts'
import { NoClaudeData } from '../components/ClaudeOnly.tsx'
import { DataTable, usageColumns } from '../components/DataTable.tsx'
import type { Column } from '../components/DataTable.tsx'
import { refOf } from '../components/route.ts'
import { SessionTable } from '../components/SessionTable.tsx'
import { figuresFor, ModelTable, NoUsage, savedNote, useOpenPeriod } from '../components/usage.tsx'

export function Projects() {
  const { route, snapshot, range } = useApp()
  const rows = useMemo(() => filterProjectDays(snapshot.projectDays, range), [snapshot, range])
  const known = useMemo(
    () => [...snapshot.projectDays, ...snapshot.sessions].find((r) => r.project !== null && refOf(r.project) === route.id)?.project ?? null,
    [snapshot, route.id],
  )
  return (
    <>
      {route.id ? <ProjectDetail project={known} /> : (
        <>
          <PageHead title="Projects">The folders you used Claude Code in. Other agents do not record this.</PageHead>
          {snapshot.projectDays.length === 0 ? <NoClaudeData report="projects" what="projects" />
            : rows.length === 0 ? <NoUsage what="project usage" /> : <ProjectList />}
        </>
      )}
    </>
  )
}

function ProjectList() {
  const { snapshot, range, masker, link, go, theme, route: { metric } } = useApp()
  const groups = useMemo(() => groupByProject(filterProjectDays(snapshot.projectDays, range)), [snapshot, range])
  const total = addTotals(groups.map((g) => g.totals))
  const columns: Column<Group>[] = [
    {
      key: 'project', label: 'Project', value: (g) => masker.project(g.key),
      cell: (g) => (
        <span className="name-cell">
          <a className="clip wide" title={masker.project(g.key)} href={link({ id: refOf(g.key) })}>{masker.project(g.key)}</a>
          {g.fromHistory && <SavedTag />}
        </span>
      ),
    },
    ...usageColumns<Group>((g) => g.totals, true),
  ]
  return (
    <>
      <ChartCard title={metric === 'cost' ? 'Which projects cost most?' : 'Which projects used most?'} fileName="projects"
        caption={`Bigger boxes ${metric === 'cost' ? 'cost more' : 'used more tokens'}. Select one to open it.${unpricedNote(total, metric)}`}
        table={{ headers: ['Project', 'Tokens', 'Estimated API cost'], rows: groups.map((g) => [masker.project(g.key), g.totals.tokens, formatCost(g.totals)]) }} emptyText={noPriceText(total, metric)}>
        <TreemapChart theme={theme} format={metricFormat(metric)} onSelect={(key) => go({ id: refOf(key) })}
          items={groups.map((g) => ({ key: g.key, name: masker.project(g.key), value: metricOf(g.totals, metric), partial: metric === 'cost' && g.totals.unpricedTokens > 0 }))} />
      </ChartCard>
      <Panel title="All projects" note={<CostMethodNote />}>
        {savedNote(groups)}
        <DataTable label="Projects" rows={groups} columns={columns} rowKey={(g) => g.key} initialSort={{ key: 'cost', down: true }} fileName="all-projects" />
      </Panel>
    </>
  )
}

export function CostMethodNote() {
  const { settings: { claudeCostMode } } = useApp()
  const method = {
    auto: "These costs come from Claude Code's own logs, or are worked out from tokens when a log has none.",
    calculate: "These costs are worked out from tokens. Any cost in Claude Code's own logs is ignored.",
    display: "These costs come only from Claude Code's own logs, so usage logged without a cost has no price here.",
  }[claudeCostMode]
  return <>{method} They can differ slightly from the other pages. You can change this in Settings.</>
}

function ProjectDetail({ project }: { project: string | null }) {
  const { snapshot, range, tz, masker, link, theme, settings: { weekStart }, route: { metric, preset } } = useApp()
  const openPeriod = useOpenPeriod()
  const rows = useMemo(() => filterProjectDays(snapshot.projectDays, range).filter((r) => r.project === project), [snapshot, range, project])
  const days = useMemo(() => groupByPeriod(rows, 'day', weekStart, range), [rows, weekStart, range])
  const sessions = useMemo(() => filterSessions(snapshot.sessions, range, null, tz, preset === 'all').filter((s) => project !== null && s.project === project), [snapshot, range, tz, project, preset])
  const total = addTotals(days.map((g) => g.totals))
  const back = { href: link({ id: null }), label: 'All projects' }
  if (project === null) {
    return (
      <>
        <PageHead title="Project not found" back={back} />
        <section className="message"><h2>This project is not in your data</h2><p>Its logs may have been deleted before Promptometer could save them.</p></section>
      </>
    )
  }
  return (
    <>
      <PageHead title={masker.project(project)} back={back} />
      {rows.length === 0 && sessions.length === 0 ? <NoUsage what="use of this project" /> : (
        <>
          <Figures items={figuresFor(total)} />
          <ChartCard title="Day by day" fileName="project-by-day"
            caption={`${metric === 'cost' ? 'Estimated API cost' : 'Tokens'} for this project each day. Select a day to see its sessions.${unpricedNote(total, metric)}`}
            table={{ headers: ['Day', metric === 'cost' ? 'Estimated API cost' : 'Tokens'], rows: days.map((g) => [g.key, metric === 'cost' ? formatCost(g.totals) : g.totals.tokens]) }} emptyText={noPriceText(total, metric)}>
            <TrendChart partial={metric === 'cost' ? days.map((g) => g.totals.unpricedTokens > 0) : undefined} kind="bar" theme={theme} format={metricFormat(metric)} labels={days.map((g) => dayLabel(g.key))}
              series={[{ name: masker.project(project), color: agentColor('claude', theme), values: days.map((g) => metricOf(g.totals, metric)) }]}
              onSelect={(i) => { if (days[i]) openPeriod(days[i].key, 'day') }} />
          </ChartCard>
          <Panel title="Models"><ModelTable rows={rows} label="Models used in this project" fileName="project-models" /></Panel>
          {sessions.length > 0 && <Panel title="Sessions" note="Conversations last used in these dates."><SessionTable sessions={sessions} fileName="project-sessions" /></Panel>}
        </>
      )}
    </>
  )
}
