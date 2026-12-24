import { useEffect, useRef, useState } from 'react'
import { listen } from '@tauri-apps/api/event'
import { useApp } from '../state.tsx'
import { dayInZone } from '../lib/dates.ts'
import { useTrayOn } from '../lib/tray.ts'
import { sendBudgetAlert, updateTray } from './shell.ts'

/** Keeps the tray icon up to date and sends budget alerts. Shows nothing itself. */
export function Tasks() {
  const { snapshot, settings, tz, checked, refreshing, refresh } = useApp()
  const tray = useTrayOn()
  const today = useToday(tz)
  const current = checked && snapshot.meta.reports.usage.ok
  const trayDay = useRef(today)

  useEffect(() => {
    // After a failed update the tray keeps its figures, except yesterday's.
    if (!tray || (!current && trayDay.current === today)) return
    trayDay.current = today
    updateTray(true, snapshot.daily, new Date(), tz).catch(console.error)
  }, [tray, current, snapshot, tz, today])

  useEffect(() => {
    if (current && !refreshing) sendBudgetAlert(snapshot.daily, new Date(), tz, settings.monthlyBudget).catch(console.error)
  }, [current, refreshing, snapshot, tz, settings.monthlyBudget])

  useEffect(() => {
    const listening = listen('tray-refresh', refresh)
    listening.catch(console.error)
    return () => { listening.then((stop) => stop()).catch(() => {}) }
  }, [refresh])

  return null
}

function useToday(tz: string): string {
  const [today, setToday] = useState(() => dayInZone(new Date(), tz))
  useEffect(() => {
    const check = () => setToday(dayInZone(new Date(), tz))
    check()
    const timer = setInterval(check, 15_000)
    return () => clearInterval(timer)
  }, [tz])
  return today
}
