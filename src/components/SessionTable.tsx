import { useMemo } from 'react'
import type { SessionRow } from '../../shared/types.ts'
import { useApp } from '../state.tsx'
import { agentName } from '../lib/agents.ts'
import { sumModels } from '../lib/money.ts'
import type { Totals } from '../lib/money.ts'
import { DataTable, usageColumns } from './DataTable.tsx'
import type { Column } from './DataTable.tsx'
import { refOf } from './route.ts'
import { savedNote } from './usage.tsx'
import { csvTime, AgentTag, SavedTag, timeLabel } from './ui.tsx'

interface Row { session: SessionRow; totals: Totals }

export function SessionTable({ sessions, fileName }: { sessions: SessionRow[]; fileName: string }) {
  const { masker, link, tz } = useApp()
  const rows = useMemo(() => sessions.map((session) => ({ session, totals: sumModels(session.models) })), [sessions])
  const columns = useMemo<Column<Row>[]>(() => [
    {
      key: 'session', label: 'Session', value: ({ session }) => masker.session(session.id),
      cell: ({ session }) => (
        <span className="name-cell">
          <a className="clip" title={masker.session(session.id)} href={link({ page: 'sessions', id: refOf(session.id), model: null })}>{masker.session(session.id)}</a>
          {session.fromHistory && <SavedTag />}
        </span>
      ),
    },
    { key: 'agent', label: 'Agent', value: ({ session }) => agentName(session.agent), cell: ({ session }) => <AgentTag id={session.agent} /> },
    {
      key: 'project', label: 'Project', value: ({ session }) => (session.project ? masker.project(session.project) : ''),
      cell: ({ session }) => session.project && <span className="clip" title={masker.project(session.project)}>{masker.project(session.project)}</span>,
    },
    { key: 'last', label: 'Last used', value: ({ session }) => Date.parse(session.lastActivity),
      cell: ({ session }) => timeLabel(session.lastActivity, tz), csv: ({ session }) => csvTime(session.lastActivity, tz) },
    ...usageColumns<Row>((r) => r.totals),
  ], [masker, link, tz])
  return (
    <>
      {savedNote(sessions)}
      <DataTable label="Sessions" rows={rows} columns={columns} rowKey={({ session }) => `${session.agent} ${session.id}`}
        initialSort={{ key: 'last', down: true }} fileName={fileName} />
    </>
  )
}
