import type { Level } from './budget.ts'
import { formatCost, formatUsd, limitShare, type Totals } from './money.ts'

export type Alert = 'warn' | 'over'
/** The highest alert already sent for each month and budget. */
export type SentAlerts = Record<string, Alert>

/** month is YYYY-MM. */
export const alertKey = (month: string, budget: number) => `${month}|${budget}`

export function dueAlert(key: string, level: Level, sent: SentAlerts): Alert | null {
  if (level === 'over') return sent[key] === 'over' ? null : 'over'
  return level === 'warn' && !sent[key] ? 'warn' : null
}

export function alertText(alert: Alert, spent: Totals, budget: number): { title: string; body: string } {
  const used = `${Math.round(limitShare(spent.cost / budget) * 100)}% of your monthly budget is used`
  return {
    title: alert === 'over' ? 'Your monthly budget is used up' : spent.unpricedTokens > 0 ? `At least ${used}` : used,
    body: `Estimated cost this month: ${formatCost(spent)} of your ${formatUsd(budget)} budget.`,
  }
}
