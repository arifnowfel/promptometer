import type { ReactNode } from 'react'
import { useApp } from '../state.tsx'
import { agentColor, agentName } from '../lib/agents.ts'
import type { DateRange } from '../lib/dates.ts'
import type { Metric } from '../lib/group.ts'
import { formatCost, formatTokens, formatUsd, limitShare } from '../lib/money.ts'
import type { Totals } from '../lib/money.ts'
import { periodLabel } from '../lib/dates.ts'

export const metricOf = (t: Totals, metric: Metric) => (metric === 'cost' ? t.cost : t.tokens)
export const metricFormat = (metric: Metric) => (metric === 'cost' ? formatUsd : formatTokens)
export const metricText = (t: Totals, metric: Metric) => (metric === 'cost' ? formatCost(t) : `${formatTokens(t.tokens)} tokens`)
export const percent = (share: number) => (share > 0 && share < 0.01 ? '<1%' : `${Math.round(share * 100)}%`)
export const limitPercent = (share: number) => percent(limitShare(share))
export const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`

/** Cost for a table or CSV: a plain number only when every token has a price. */
export const costCell = (t: Totals): string | number => (t.unpricedTokens > 0 ? formatCost(t) : Number(t.cost.toFixed(4)))

export const dayLabel = (day: string) => periodLabel(day, 'day')
export const rangeLabel = (r: DateRange) => (r.from === r.to ? dayLabel(r.from) : `${dayLabel(r.from)} to ${dayLabel(r.to)}`)

export const timeLabel = (iso: string, timeZone: string, year?: 'numeric') =>
  new Date(iso).toLocaleString('en-US', { timeZone, year, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

/** 2026-12-25 14:05:00 on the same clock as the page, which spreadsheets read as a time. */
export const csvTime = (iso: string, timeZone: string) => new Date(iso).toLocaleString('sv-SE', { timeZone })

/** Added to chart captions, since a chart can only draw usage that has a price. */
export const unpricedNote = (t: Totals, metric: Metric) =>
  metric === 'cost' && t.unpricedTokens > 0 ? ` Prices are missing for ${formatTokens(t.unpricedTokens)} tokens, so the real cost is higher.` : ''

/** Shown in place of a cost chart when nothing in it has a price. */
export const noPriceText = (t: Totals, metric: Metric) =>
  metric === 'cost' && t.cost === 0 && t.unpricedTokens > 0 ? 'These models have no price, so there is no cost to show. Select Tokens at the top to see your use.' : undefined

export function Cost({ of: t }: { of: Totals }) {
  const unpriced = t.unpricedTokens > 0
  return (
    <span className={unpriced ? 'cost unpriced' : 'cost'}
      title={unpriced ? 'Some of these tokens come from models with no known price, so their cost is not included.' : undefined}>
      {formatCost(t)}
    </span>
  )
}

export function AgentTag({ id }: { id: string }) {
  const { theme } = useApp()
  return <span className="tag"><span className="swatch" style={{ background: agentColor(id, theme) }} />{agentName(id)}</span>
}

export function SavedTag() {
  return <span className="saved" title="At least part of this comes from Promptometer's own history, because the original logs are gone.">from history</span>
}

export function Segmented<T extends string>({ label, value, options, onChange }: {
  label: string
  value: T
  options: readonly (readonly [T, string])[]
  onChange(value: T): void
}) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map(([key, text]) => (
        <button key={key} type="button" aria-pressed={key === value} onClick={() => onChange(key)}>{text}</button>
      ))}
    </div>
  )
}

export function Panel({ title, note, children, className = '' }: { title: string; note?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`panel ${className}`}>
      <h2>{title}</h2>
      {note && <p className="note">{note}</p>}
      {children}
    </section>
  )
}

export function Message({ title, children }: { title: string; children: ReactNode }) {
  return <section className="message"><h2>{title}</h2>{children}</section>
}

export function PageHead({ title, children, back }: { title: string; children?: ReactNode; back?: { href: string; label: string } }) {
  return (
    <header className="page-head">
      {back && <a className="back" href={back.href}>{back.label}</a>}
      <h1 tabIndex={-1}>{title}</h1>
      {children && <p>{children}</p>}
    </header>
  )
}

/** Exact figures for one agent, model, session or project. */
export function Figures({ items }: { items: { label: string; value: ReactNode; note?: string }[] }) {
  return (
    <dl className="figures">
      {items.map((item) => (
        <div key={item.label}>
          <dt>{item.label}</dt>
          <dd>{item.value}</dd>
          {item.note && <dd className="figure-note">{item.note}</dd>}
        </div>
      ))}
    </dl>
  )
}
