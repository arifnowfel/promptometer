import { useDeferredValue, useLayoutEffect, useMemo, useState } from 'react'
import type { SessionRow } from '../../shared/types.ts'
import { useApp } from '../state.tsx'
import { ChartCard, ScatterChart } from '../charts/index.ts'
import { agentColor, agentName } from '../lib/agents.ts'
import { dayInZone } from '../lib/dates.ts'
import { formatTokens, formatUsd, sumModels } from '../lib/money.ts'
import { filterSessions } from '../lib/select.ts'
import type { TableView } from '../components/DataTable.tsx'
import { refOf } from '../components/route.ts'
import { SessionTable, UndatedNote } from '../components/SessionTable.tsx'
import { figuresFor, ModelTable } from '../components/usage.tsx'
import { AgentTag, count, Figures, PageHead, Panel, rangeLabel, SavedTag, timeLabel } from '../components/ui.tsx'

export function Sessions() {
  const { route: { id }, snapshot, settings: { privacy } } = useApp()
  // Kept here, so that going back from a session finds the list as it was.
  const [search, setSearch] = useState('')
  const view = useState<TableView | null>(null)
  // The search box may hold a real name.
  useLayoutEffect(() => { if (privacy) setSearch('') }, [privacy])
  if (!id) return <SessionList search={search} setSearch={setSearch} view={view} />
  return <SessionDetail key={id} session={snapshot.sessions.find((s) => refOf(s.id) === id)} />
}

function SessionList({ search, setSearch, view }: {
  search: string
  setSearch(search: string): void
  view: readonly [TableView | null, (view: TableView) => void]
}) {
  const { snapshot, range, askedRange, route: { agent, model, project, preset }, tz, masker, theme, go, link } = useApp()
  const wanted = useDeferredValue(search.trim().toLowerCase())
  const anyDate = useMemo(() => snapshot.sessions.filter((s) => (agent === null || s.agent === agent)
    && (model === null || s.models.some((m) => m.model === model))
    && (project === null || (s.project !== null && refOf(s.project) === project))), [snapshot, agent, model, project])
  const inRange = useMemo(() => filterSessions(anyDate, range, null, tz, preset === 'all'), [anyDate, range, tz, preset])
  const projectName = project && [...snapshot.sessions, ...snapshot.projectDays].find((r) => r.project !== null && refOf(r.project) === project)?.project
  const sessions = useMemo(() => (wanted
    ? inRange.filter((s) => [masker.session(s.id), s.project ? masker.project(s.project) : '', agentName(s.agent), ...s.models.map((m) => m.model)]
        .some((text) => text.toLowerCase().includes(wanted)))
    : inRange), [inRange, wanted, masker])
  const points = useMemo(() => sessions.flatMap((s) => {
    const totals = sumModels(s.models)
    return totals.unpricedTokens > 0 || totals.tokens === 0 ? [] : [{
      id: s.id, name: masker.session(s.id), group: agentName(s.agent), color: agentColor(s.agent, theme),
      x: totals.tokens, y: totals.cost, date: s.lastActivity ? dayInZone(s.lastActivity, tz) : 'Unknown',
    }]
  }), [sessions, masker, theme, tz])
  const hidden = sessions.length - points.length

  return (
    <>
      <PageHead title="Sessions">A session is one conversation with an agent. It is listed on the day it was last used, with everything it used since it began.</PageHead>
      {(model || project) && (
        <div className="page-tools">
          {model && <a className="button small" href={link({ model: null })}><span className="clip">Model: {model}</span><span aria-hidden="true"> ✕</span><span className="sr-only">, remove this filter</span></a>}
          {project && <a className="button small" href={link({ project: null })}><span className="clip">Project: {projectName ? masker.project(projectName) : 'unknown'}</span><span aria-hidden="true"> ✕</span><span className="sr-only">, remove this filter</span></a>}
        </div>
      )}
      <UndatedNote sessions={anyDate} />
      {inRange.length === 0 ? (
        <section className="message">
          <h2>{preset === 'all' ? 'No sessions found' : 'No session was last used in these dates'}</h2>
          <p>{preset === 'all' ? `Nothing is recorded for ${agent ? agentName(agent) : 'any agent'}${model || project ? ' with these filters' : ''}.`
            : `You asked for ${rangeLabel(askedRange)}. A session that continued later is listed on the last day it was used.`}</p>
          {preset !== 'all' ? <p><a className="button" href={link({ preset: 'all', custom: null })}>Show all time</a></p>
            : agent && <p><a className="button" href={link({ agent: null })}>Show all agents</a></p>}
        </section>
      ) : (
        <>
          <div className="page-tools">
            <input type="search" className="search" aria-label="Search sessions" placeholder="Search by session, project, agent or model" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          {sessions.length === 0 ? <section className="message"><h2>No matching sessions</h2><p>Nothing matches “{search}”. Try part of a project or model name.</p></section> : (
            <>
              <ChartCard title="Which sessions were unusually expensive?" fileName="sessions-cost"
                caption={`Each dot is a session. Dots further right used more tokens, and dots higher up cost more.${hidden ? ` Leaves out ${count(hidden, 'session')} with no full price.` : ''} Select one to open it.`}
                table={{ headers: ['Session', 'Agent', 'Last used', 'Tokens', 'Estimated API cost'], rows: points.map((p) => [p.name, p.group, p.date, p.x, formatUsd(p.y)]) }}
                emptyText={hidden ? 'None of these sessions has a full price, so there is no cost to compare.' : undefined}>
                <ScatterChart points={points} xFormat={formatTokens} yFormat={formatUsd} theme={theme} onSelect={(id) => go({ id: refOf(id) })} />
              </ChartCard>
              <Panel title="All sessions"><SessionTable sessions={sessions} fileName="sessions" view={view} /></Panel>
            </>
          )}
        </>
      )}
    </>
  )
}

function SessionDetail({ session }: { session: SessionRow | undefined }) {
  const { masker, link, tz } = useApp()
  const back = { href: link({ id: null }), label: 'All sessions' }
  if (!session) {
    return (
      <>
        <PageHead title="Session not found" back={back} />
        <section className="message"><h2>This session is not in your data</h2><p>Its log may have been deleted before Promptometer could save it.</p></section>
      </>
    )
  }
  return (
    <>
      <PageHead title={masker.session(session.id)} back={back} />
      <p className="facts">
        <AgentTag id={session.agent} />
        {session.project && <a href={link({ page: 'projects', id: refOf(session.project), model: null })}>{masker.project(session.project)}</a>}
        {session.firstActivity && <span>Started {timeLabel(session.firstActivity, tz)}</span>}
        <span>{session.lastActivity ? `Last used ${timeLabel(session.lastActivity, tz)}` : `${agentName(session.agent)} does not record when a session was used`}</span>
        {session.fromHistory && <SavedTag />}
      </p>
      <Figures items={figuresFor(sumModels(session.models))} />
      <Panel title="Models used"><ModelTable rows={[session]} label="Models used in this session" fileName="session-models" /></Panel>
    </>
  )
}
