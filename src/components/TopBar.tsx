import { useEffect, useRef, useState } from 'react'
import { useApp } from '../state.tsx'
import { agentName } from '../lib/agents.ts'
import type { RangePreset } from '../lib/dates.ts'
import { PAGES } from './route.ts'
import type { Metric, Page } from './route.ts'
import { Segmented } from './ui.tsx'

export const PAGE_NAMES: Record<Page, string> = {
  overview: 'Overview', trends: 'Trends', agents: 'Agents', models: 'Models',
  sessions: 'Sessions', projects: 'Projects', blocks: 'Blocks',
}
const RANGES: [RangePreset, string][] = [['7d', '7 days'], ['30d', '30 days'], ['month', 'This month'], ['all', 'All time'], ['custom', 'Custom']]
const METRICS: [Metric, string][] = [['cost', 'Cost'], ['tokens', 'Tokens']]

export function TopBar({ onSettings }: { onSettings(): void }) {
  const { route, link, go, askedRange, agents, settings, saveSettings, snapshot, tz, refreshing, refresh } = useApp()
  const [privacyError, setPrivacyError] = useState<string | null>(null)
  const onAgentPage = route.page === 'agents' && route.id !== null
  const agent = onAgentPage ? route.id : route.agent
  const claudeOnly = route.page === 'projects' || route.page === 'blocks'
  const updated = snapshot.meta.updatedAt

  const setPreset = (preset: RangePreset) => go({ preset, custom: preset === 'custom' ? askedRange : null })
  const setDay = (edge: 'from' | 'to', day: string) => {
    const next = { ...askedRange, [edge]: day }
    if (next.from > next.to) next[edge === 'from' ? 'to' : 'from'] = day
    go({ preset: 'custom', custom: next })
  }

  return (
    <div className="topbar">
      <div className="topbar-row">
        <a className="brand" href={link({ page: 'overview', id: null, model: null })}>Promptometer</a>
        <nav aria-label="Pages">
          {PAGES.map((page) => (
            <a key={page} href={link({ page, id: null, model: null, project: null })} aria-current={page === route.page ? 'page' : undefined}>{PAGE_NAMES[page]}</a>
          ))}
        </nav>
        <button type="button" className="button push" aria-pressed={settings.privacy}
          title="Replaces project names and session IDs with numbers, for screenshots"
          onClick={() => {
            setPrivacyError(null)
            saveSettings({ privacy: !settings.privacy }).catch((e: Error) => setPrivacyError(e.message))
          }}>
          {settings.privacy ? 'Names hidden' : 'Hide names'}
        </button>
        <button type="button" className="button" onClick={onSettings}>Settings</button>
      </div>
      <div className="topbar-row filters">
        <Segmented label="Date range" value={route.preset} options={RANGES} onChange={setPreset} />
        {route.preset === 'custom' && (
          <span className="dates">
            <DateBox label="From" value={askedRange.from} onApply={(day) => setDay('from', day)} />
            to
            <DateBox label="To" value={askedRange.to} onApply={(day) => setDay('to', day)} />
          </span>
        )}
        {claudeOnly ? <span className="fixed-agent">Claude only</span> : (
          <select aria-label="Agent" value={agent ?? ''}
            onChange={(e) => go(onAgentPage ? { id: e.target.value || null, agent: null } : { agent: e.target.value || null })}>
            <option value="">All agents</option>
            {(agent && !agents.includes(agent) ? [...agents, agent] : agents).map((id) => <option key={id} value={id}>{agentName(id)}</option>)}
          </select>
        )}
        <Segmented label="Show charts by" value={route.metric} options={METRICS} onChange={(metric) => go({ metric })} />
        <span className="updated push">
          {refreshing ? 'Updating…' : updated ? `Updated at ${new Date(updated).toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' })}` : 'Not updated yet'}
        </span>
        <button type="button" className="button" onClick={refresh} aria-disabled={refreshing}>Refresh</button>
      </div>
      {privacyError && <p className="topbar-error" role="alert">Your choice to hide or show names was not saved. {privacyError}</p>}
    </div>
  )
}

/** Typing passes through dates like 0002-12-25, so it applies on Enter or on leaving the box. A calendar pick applies at once. */
function DateBox({ label, value, onApply }: { label: string; value: string; onApply(day: string): void }) {
  const [draft, setDraft] = useState(value)
  const typing = useRef(false)
  useEffect(() => setDraft(value), [value])
  const apply = (day: string) => {
    setDraft(value) // shows the date in use when this one is half-typed or outside the saved days
    if (day >= '2000-01-01' && day <= '2099-12-31' && day !== value) onApply(day)
  }
  return (
    <input type="date" aria-label={label} value={draft} min="2000-01-01" max="2099-12-31"
      onPointerDown={() => { typing.current = false }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') apply(e.currentTarget.value)
        typing.current = !e.altKey && ((e.key.length === 1 && e.key !== ' ') || ['Backspace', 'Delete', 'ArrowUp', 'ArrowDown'].includes(e.key))
      }}
      onChange={(e) => { setDraft(e.target.value); if (!typing.current) apply(e.target.value) }}
      onBlur={(e) => apply(e.target.value)} />
  )
}
