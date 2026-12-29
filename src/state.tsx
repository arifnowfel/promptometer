import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { DailyRow, Settings, Snapshot } from '../shared/types.ts'
import { parseHash, toHash } from './components/route.ts'
import type { Route } from './components/route.ts'
import type { Theme } from './lib/agents.ts'
import { api } from './lib/api.ts'
import { dayInZone, resolveRange } from './lib/dates.ts'
import { groupByModel } from './lib/group.ts'
import type { DateRange } from './lib/dates.ts'
import { createMasker } from './lib/privacy.ts'
import type { Masker } from './lib/privacy.ts'
import { filterDaily } from './lib/select.ts'
import { trayOn } from './lib/tray.ts'

const REFRESH_MS = 5 * 60_000
const inApp = import.meta.env.MODE === 'app'
/** Settings that change what the server reads, so the reports must run again. */
const DATA_SETTINGS = ['timezone', 'priceSource', 'claudeCostMode', 'blockHours'] as const

interface AppState {
  snapshot: Snapshot
  settings: Settings
  theme: Theme
  now: Date
  refreshing: boolean
  /** a refresh is running and there is no result for these settings yet */
  reading: boolean
  /** a refresh has worked with these settings, so the data is not just what was saved */
  checked: boolean
  error: string | null
  dismissError(): void
  refresh(): void
  saveSettings(changes: Partial<Settings>): Promise<void>
  clearHistory(): Promise<void>

  route: Route
  /** address for the current route with some parts changed */
  link(changes: Partial<Route>): string
  go(changes: Partial<Route>): void

  tz: string
  /** dates in use; never wider than the data */
  range: DateRange
  /** dates to name on screen: as chosen, when that lies wholly outside the data */
  askedRange: DateRange
  masker: Masker
  /** agents seen on this device, any date */
  agents: string[]
  /** every model seen, any date; keeps colours the same under every filter */
  models: string[]
  /** all dates, agent filter applied */
  agentDaily: DailyRow[]
  /** range and agent filters applied */
  daily: DailyRow[]
}

const Context = createContext<AppState | null>(null)

export function useApp(): AppState {
  const value = useContext(Context)
  if (!value) throw new Error('useApp needs AppStateProvider')
  return value
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))

function useTheme(choice: Settings['theme']): Theme {
  const [systemDark, setSystemDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches)
  useEffect(() => {
    const query = matchMedia('(prefers-color-scheme: dark)')
    const update = () => setSystemDark(query.matches)
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  const theme = choice === 'system' ? (systemDark ? 'dark' : 'light') : choice
  useLayoutEffect(() => { document.documentElement.dataset.theme = theme }, [theme])
  return theme
}

function useRoute(): Route {
  const [hash, setHash] = useState(() => location.hash)
  useEffect(() => {
    const update = () => setHash(location.hash)
    addEventListener('hashchange', update)
    return () => removeEventListener('hashchange', update)
  }, [])
  return useMemo(() => parseHash(hash), [hash])
}

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [settings, setSettings] = useState<Settings | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [now, setNow] = useState(() => new Date())
  /** A refresh has succeeded with the current settings, so missing data really is missing. */
  const [checked, setChecked] = useState(false)
  const busy = useRef(false)
  const lastStart = useRef(0)
  /** Number of the newest refresh. An older one may still answer, and must not replace newer data. */
  const newest = useRef(0)
  /** Changes with every save, so settings read before a save cannot undo it. */
  const saves = useRef(0)
  /** Names were hidden here but that could not be saved: keep them hidden. */
  const keepHidden = useRef(false)
  const theme = useTheme(settings?.theme ?? 'system')
  const route = useRoute()

  /** Another tab may have changed the settings, for example to hide names. */
  const readSettings = useCallback(async () => {
    const before = saves.current
    const saved = await api.getSettings()
    if (saves.current === before) setSettings(keepHidden.current ? { ...saved, privacy: true } : saved)
  }, [])

  const load = useCallback(async (first = false) => {
    const mine = ++newest.current
    const isNewest = () => newest.current === mine
    busy.current = true
    lastStart.current = Date.now()
    setRefreshing(true)
    setNow(new Date())
    try {
      // Settings come first: no names may be drawn before we know whether to hide them.
      await readSettings()
      if (first) {
        const saved = await api.getSnapshot()
        if (isNewest()) setSnapshot(saved)
      }
      const fresh = await api.refresh()
      if (!isNewest()) return
      setSnapshot(fresh)
      setError(null)
      setChecked(true)
    } catch (e) {
      if (isNewest()) setError(messageOf(e))
    } finally {
      if (isNewest()) {
        busy.current = false
        setNow(new Date())
        setRefreshing(false)
      }
    }
  }, [readSettings])

  const refresh = useCallback(() => { if (!busy.current) void load() }, [load])
  const start = useCallback(() => { if (!busy.current) void load(true) }, [load])
  useEffect(start, [start])

  const ready = snapshot !== null && settings !== null
  useEffect(() => {
    if (!ready) return
    const refreshIfVisible = () => { if (!document.hidden) refresh() }
    // Windows slows the timers of a hidden window, so the app looks at the time that has passed. The clock may also be set back.
    const refreshIfDue = () => {
      if ((!document.hidden || trayOn()) && Math.abs(Date.now() - lastStart.current) >= REFRESH_MS) refresh()
    }
    const timer = inApp ? setInterval(refreshIfDue, 15_000) : setInterval(refreshIfVisible, REFRESH_MS)
    document.addEventListener('visibilitychange', refreshIfVisible)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refreshIfVisible)
    }
  }, [ready, refresh])

  const saveSettings = useCallback(async (changes: Partial<Settings>) => {
    const mine = ++saves.current
    // Hide names at once, even if saving the choice fails.
    if (changes.privacy) {
      keepHidden.current = true
      setSettings((s) => s && { ...s, privacy: true })
    }
    const saved = await api.putSettings(changes)
    if (changes.privacy !== undefined) keepHidden.current = false
    if (saves.current === mine) {
      saves.current++ // settings read while this was being saved may be older
      setSettings(saved)
    }
    if (DATA_SETTINGS.some((key) => key in changes)) {
      setChecked(false)
      void load()
    }
  }, [load])

  const clearHistory = useCallback(async () => {
    const empty = await api.deleteHistory()
    setSnapshot(empty)
    setChecked(false)
    void load()
  }, [load])

  const view = useMemo(() => {
    if (!snapshot) return null
    const oldest = <T,>(rows: T[], when: (row: T) => string) => [...rows].sort((a, b) => (when(a) < when(b) ? -1 : 1))
    const unique = (names: (string | null)[]) => [...new Set(names.filter((n) => n !== null))]
    const { daily, sessions, projectDays, blocks, meta } = snapshot
    const min = (values: string[]) => values.reduce<string | null>((low, v) => (low === null || v < low ? v : low), null)
    // The 8 most used models come first, since those get a colour of their own.
    const mostUsed = groupByModel(daily).sort((a, b) => b.totals.tokens - a.totals.tokens).slice(0, 8).map((g) => g.key).sort()
    const firstTime = min([...sessions.map((s) => s.lastActivity).filter((t) => t !== null), ...blocks.map((b) => b.start)])
    const bySessionAge = oldest(sessions, (s) => `${s.firstActivity ?? s.lastActivity ?? 'undated'} ${s.id}`)
    return {
      tz: meta.timezone,
      agents: unique([...daily.map((r) => r.agent), ...sessions.map((r) => r.agent)]),
      models: unique([...mostUsed, ...unique([...daily, ...sessions, ...projectDays].flatMap((r) => r.models.map((m) => m.model))).sort()]),
      firstDay: min([...daily, ...projectDays].map((r) => r.date).concat(firstTime ? dayInZone(firstTime, meta.timezone) : [])),
      projects: unique([...oldest(projectDays, (p) => `${p.date} ${p.project}`), ...bySessionAge].map((r) => r.project)),
      sessionIds: bySessionAge.map((s) => s.id),
    }
  }, [snapshot])

  const privacy = settings?.privacy ?? true
  const masker = useMemo(() => createMasker(view?.projects ?? [], view?.sessionIds ?? [], privacy), [view, privacy])

  const range = useMemo(
    () => view && resolveRange(route.preset, route.custom, now, view.tz, view.firstDay),
    [view, route.preset, route.custom, now],
  )
  const from = range?.from
  const to = range?.to
  const agentDaily = useMemo(
    () => (snapshot?.daily ?? []).filter((r) => route.agent === null || r.agent === route.agent),
    [snapshot, route.agent],
  )
  const daily = useMemo(
    () => (from && to ? filterDaily(agentDaily, { from, to }, null) : []),
    [agentDaily, from, to],
  )

  if (!snapshot || !settings || !view || !range) {
    return (
      <main className="start">
        <h1>Promptometer</h1>
        {error && !refreshing ? (
          <>
            <p>{error}</p>
            <button type="button" className="button primary" onClick={() => { setError(null); start() }}>Try again</button>
          </>
        ) : (
          <p role="status">Opening your usage…</p>
        )}
      </main>
    )
  }

  const outside = route.custom && (route.custom.to < range.from || route.custom.from > range.to)
  const link = (changes: Partial<Route>) => toHash({ ...route, ...changes })
  const value: AppState = {
    snapshot, settings, theme, now, refreshing, reading: refreshing && !checked, checked, error, refresh, saveSettings, clearHistory,
    dismissError: () => setError(null),
    route, link, go: (changes) => { location.hash = link(changes) },
    tz: view.tz, agents: view.agents, models: view.models, range, askedRange: outside ? route.custom! : range, masker, agentDaily, daily,
  }
  return <Context.Provider value={value}>{children}</Context.Provider>
}

