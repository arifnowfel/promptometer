import { useDeferredValue, useLayoutEffect, useMemo, useState } from 'react'
import type { SessionRow } from '../../shared/types.ts'
import { useApp } from '../state.tsx'
import { ChartCard, ScatterChart } from '../charts/index.ts'
import { agentColor, agentName } from '../lib/agents.ts'
import { dayInZone } from '../lib/dates.ts'
import { formatTokens, formatUsd, sumModels } from '../lib/money.ts'
import { filterSessions } from '../lib/select.ts'
import { refOf } from '../components/route.ts'
import { SessionTable } from '../components/SessionTable.tsx'
import { figuresFor, ModelTable, NoUsage } from '../components/usage.tsx'
import { AgentTag, count, Figures, PageHead, Panel, SavedTag, timeLabel } from '../components/ui.tsx'

export function Sessions() {
  const { route, snapshot } = useApp()
  const { id } = route
  if (!id) return <SessionList />
  return <SessionDetail session={snapshot.sessions.find((s) => refOf(s.id) === id)} />
}

function SessionList() {
  const { snapshot, range, route: { agent }, tz, masker, theme, go, settings: { privacy } } = useApp()
  const [search, setSearch] = useState('')
  // The search box may hold a real name.
  useLayoutEffect(() => { if (privacy) setSearch('') }, [privacy])
  const wanted = useDeferredValue(search.trim().toLowerCase())
  const inRange = useMemo(() => filterSessions(snapshot.sessions, range, agent, tz), [snapshot, range, agent, tz])
  const sessions = useMemo(() => (wanted
    ? inRange.filter((s) => [masker.session(s.id), s.project ? masker.project(s.project) : '', agentName(s.agent), ...s.models.map((m) => m.model)]
        .some((text) => text.toLowerCase().includes(wanted)))
    : inRange), [inRange, wanted, masker])
  const points = useMemo(() => sessions.flatMap((s) => {
    const totals = sumModels(s.models)
    return totals.unpricedTokens > 0 || totals.tokens === 0 ? [] : [{
      id: s.id, name: masker.session(s.id), group: agentName(s.agent), color: agentColor(s.agent, theme),
      x: totals.tokens, y: totals.cost, date: dayInZone(s.lastActivity, tz),
    }]
  }), [sessions, masker, theme, tz])
  const hidden = sessions.length - points.length

  return (
    <>
      <PageHead title="Sessions">A session is one conversation with an agent. It is listed on the day it was last used, with everything it used since it began.</PageHead>
      {inRange.length === 0 ? <NoUsage what="sessions" /> : (
        <>
          <div className="page-tools">
            <input type="search" className="search" aria-label="Search sessions" placeholder="Search by session, project, agent or model" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          {sessions.length === 0 ? <section className="message"><h2>No matching sessions</h2><p>Nothing matches “{search}”. Try part of a project or model name.</p></section> : (
            <>
              <ChartCard title="Which sessions were unusually expensive?" fileName="sessions-cost"
                caption={`Each dot is a session. Dots further right used more tokens, and dots higher up cost more.${hidden ? ` Leaves out ${count(hidden, 'session')} with no full price.` : ''} Select one to open it.`}
                table={{ headers: ['Session', 'Agent', 'Last used', 'Tokens', 'Estimated API cost'], rows: points.map((p) => [p.name, p.group, p.date, p.x, formatUsd(p.y)]) }}>
                <ScatterChart points={points} xFormat={formatTokens} yFormat={formatUsd} theme={theme} onSelect={(id) => go({ id: refOf(id) })} />
              </ChartCard>
              <Panel title="All sessions"><SessionTable sessions={sessions} fileName="sessions" /></Panel>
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
        <span>Last used {timeLabel(session.lastActivity, tz)}</span>
        {session.fromHistory && <SavedTag />}
      </p>
      <Figures items={figuresFor(sumModels(session.models))} />
      <Panel title="Models used"><ModelTable rows={[session]} label="Models used in this session" fileName="session-models" /></Panel>
    </>
  )
}
