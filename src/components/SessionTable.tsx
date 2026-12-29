import { useMemo } from 'react'
import type { SessionRow } from '../../shared/types.ts'
import { useApp } from '../state.tsx'
import { agentName } from '../lib/agents.ts'
import { sumModels } from '../lib/money.ts'
import type { Totals } from '../lib/money.ts'
import { DataTable, usageColumns } from './DataTable.tsx'
import type { Column, TableView } from './DataTable.tsx'
import { refOf } from './route.ts'
import { savedNote } from './usage.tsx'
import { count, csvTime, AgentTag, SavedTag, timeLabel } from './ui.tsx'

interface Row { session: SessionRow; totals: Totals }

/** Says where sessions without a date are, when the chosen dates leave them out. */
export function UndatedNote({ sessions }: { /** before the date filter */ sessions: SessionRow[] }) {
  const { route, link } = useApp()
  const undated = sessions.filter((s) => s.lastActivity === null).length
  if (!undated || route.preset === 'all') return null
  return (
    <p className="note">
      {count(undated, 'session')} {undated === 1 ? 'has' : 'have'} no date, because the agent does not record one. <a href={link({ preset: 'all', custom: null })}>Show all time</a> to see {undated === 1 ? 'it' : 'them'}.
    </p>
  )
}

export function SessionTable({ sessions, fileName, view }: {
  sessions: SessionRow[]
  fileName: string
  view?: readonly [TableView | null, (view: TableView) => void]
}) {
  const { masker, link, tz, route: { page, model } } = useApp()
  const keptModel = page === 'sessions' ? model : null
  const rows = useMemo(() => sessions.map((session) => ({ session, totals: sumModels(session.models) })), [sessions])
  const columns = useMemo<Column<Row>[]>(() => [
    {
      key: 'session', label: 'Session', value: ({ session }) => masker.session(session.id),
      cell: ({ session }) => (
        <span className="name-cell">
          <a className="clip" title={masker.session(session.id)} href={link({ page: 'sessions', id: refOf(session.id), model: keptModel })}>{masker.session(session.id)}</a>
          {session.fromHistory && <SavedTag />}
        </span>
      ),
    },
    { key: 'agent', label: 'Agent', value: ({ session }) => agentName(session.agent), cell: ({ session }) => <AgentTag id={session.agent} /> },
    {
      key: 'project', label: 'Project', value: ({ session }) => (session.project ? masker.project(session.project) : ''),
      cell: ({ session }) => session.project && <span className="clip" title={masker.project(session.project)}>{masker.project(session.project)}</span>,
    },
    { key: 'last', label: 'Last used', value: ({ session }) => (session.lastActivity ? Date.parse(session.lastActivity) : 0),
      cell: ({ session }) => (session.lastActivity ? timeLabel(session.lastActivity, tz) : 'Unknown'),
      csv: ({ session }) => (session.lastActivity ? csvTime(session.lastActivity, tz) : '') },
    ...usageColumns<Row>((r) => r.totals),
  ], [masker, link, tz, keptModel])
  return (
    <>
      {savedNote(sessions)}
      <DataTable label="Sessions" rows={rows} columns={columns} rowKey={({ session }) => `${session.agent} ${session.id}`}
        initialSort={{ key: 'last', down: true }} fileName={fileName} view={view} />
    </>
  )
}
