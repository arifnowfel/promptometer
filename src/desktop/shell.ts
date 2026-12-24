import type { DailyRow } from '../../shared/types.ts'
import { alertKey, alertText, dueAlert, type SentAlerts } from '../lib/alerts.ts'
import { monthForecast } from '../lib/budget.ts'
import { dayInZone } from '../lib/dates.ts'
import { addTotals, formatCost, formatTokens, sumModels } from '../lib/money.ts'
import { invoke } from './host.ts'

const ALERTS_KEY = 'promptometer-alerts'

/** Shows or removes the tray icon, with today's totals for all agents. */
export function updateTray(enabled: boolean, rows: DailyRow[], now: Date, tz: string): Promise<void> {
  const today = dayInZone(now, tz)
  const totals = addTotals(rows.filter((r) => r.date === today).map((r) => sumModels(r.models)))
  const figures = [totals.cost > 0 && formatCost(totals), totals.tokens > 0 && `${formatTokens(totals.tokens)} tokens`]
  return invoke('set_tray', { enabled, today: figures.filter(Boolean).join(', ') || 'no usage yet' })
}

/** Shows the tray icon while the first figures are still being read, so that closing the window already hides it. */
export const startTray = (): Promise<void> => invoke('set_tray', { enabled: true, today: 'reading your usage…' })

/** Whether Windows starts Promptometer, also counting a change made in Task Manager. */
export const getAutostart = (): Promise<boolean> => invoke('get_autostart')

export async function setAutostart(enabled: boolean): Promise<void> {
  const works = await invoke('set_autostart', { enabled }).then(getAutostart).then((now) => now === enabled, () => false)
  if (!works) throw new Error(`Windows did not let Promptometer turn ${enabled ? 'on' : 'off'} "Start with Windows". Try it in Windows Settings, under Apps > Startup.`)
}

function sentAlerts(): SentAlerts {
  try {
    return (JSON.parse(localStorage.getItem(ALERTS_KEY) ?? '{}') as SentAlerts | null) ?? {}
  } catch {
    return {}
  }
}
const remember = (sent: SentAlerts) => localStorage.setItem(ALERTS_KEY, JSON.stringify(sent))

/** Call only with rows from a successful refresh. */
export async function sendBudgetAlert(rows: DailyRow[], now: Date, tz: string, budget: number | null): Promise<void> {
  if (budget === null) return
  const { level, spent } = monthForecast(rows, now, tz, budget)
  const key = alertKey(dayInZone(now, tz).slice(0, 7), budget)
  const before = sentAlerts()
  const alert = dueAlert(key, level, before)
  if (!alert) return
  // Remembered first, so that it cannot be sent twice.
  remember({ ...before, [key]: alert })
  try {
    await invoke('notify', { ...alertText(alert, spent, budget) })
  } catch (e) {
    remember(before)
    throw e
  }
}
