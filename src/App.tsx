import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { useApp } from './state.tsx'
import { agentName } from './lib/agents.ts'
import { ErrorBoundary } from './components/ErrorBoundary.tsx'
import { Notices } from './components/Notices.tsx'
import { SettingsDialog } from './components/SettingsDialog.tsx'
import { PAGE_NAMES, TopBar } from './components/TopBar.tsx'
import { Message } from './components/ui.tsx'
import { Agents } from './pages/Agents.tsx'
import { Blocks } from './pages/Blocks.tsx'
import { Models } from './pages/Models.tsx'
import { Overview } from './pages/Overview.tsx'
import { Projects } from './pages/Projects.tsx'
import { Sessions } from './pages/Sessions.tsx'
import { Trends } from './pages/Trends.tsx'

const DesktopTasks = import.meta.env.MODE === 'app' ? lazy(async () => ({ default: (await import('./desktop/Tasks.tsx')).Tasks })) : null
const DesktopUpdate = import.meta.env.MODE === 'app' ? lazy(async () => ({ default: (await import('./desktop/UpdateNotice.tsx')).UpdateNotice })) : null

export function App() {
  const { route, snapshot, reading, error, link } = useApp()
  const [settingsOpen, setSettingsOpen] = useState(false)
  const { page, id, model } = route

  // Only agent names go in the title: project names and session IDs may be private.
  const title = page === 'agents' && id ? agentName(id) : PAGE_NAMES[page]
  useEffect(() => { document.title = `${title} – Promptometer` }, [title])
  const first = useRef(true)
  useEffect(() => {
    if (first.current) { first.current = false; return }
    scrollTo(0, 0)
    // Following a link inside the page removes that link, which drops keyboard focus. Leave it alone if it is still somewhere.
    if (!document.activeElement || document.activeElement === document.body) {
      const main = document.getElementById('main')
      ;(main?.querySelector('h1') ?? main)?.focus({ preventScroll: true })
    }
  }, [page, id, model])

  const empty = !snapshot.daily.length && !snapshot.sessions.length && !snapshot.blocks.length && !snapshot.projectDays.length
  const failed = Boolean(snapshot.meta.reports.usage.error ?? error)
  // Projects and Blocks have reports of their own. The other pages would show zeros that are not true.
  const missing = !snapshot.daily.length && (failed || reading)
    && (page === 'sessions' ? !snapshot.sessions.length : page !== 'projects' && page !== 'blocks')

  return (
    <>
      <a className="skip" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus() }}>Skip to content</a>
      <TopBar onSettings={() => setSettingsOpen(true)} />
      <main id="main" tabIndex={-1}>
        {DesktopUpdate && <Suspense><DesktopUpdate /></Suspense>}
        <Notices />
        {empty || missing ? <Empty reading={reading} failed={failed} /> : (
          <ErrorBoundary address={link({})}>
            {page === 'overview' && <Overview onSettings={() => setSettingsOpen(true)} />}
            {page === 'trends' && <Trends />}
            {page === 'agents' && <Agents key={id} />}
            {page === 'models' && <Models />}
            {page === 'sessions' && <Sessions />}
            {page === 'projects' && <Projects key={id} />}
            {page === 'blocks' && <Blocks />}
          </ErrorBoundary>
        )}
      </main>
      <footer className="footer">Developed by: Arif Ahmed Nowfel, 2026</footer>
      {DesktopTasks && <Suspense><DesktopTasks /></Suspense>}
      {settingsOpen && <SettingsDialog onClose={() => setSettingsOpen(false)} />}
    </>
  )
}

function Empty({ reading, failed }: { reading: boolean; failed: boolean }) {
  if (reading) {
    return (
      <Message title="Reading your usage logs">
        <p role="status">Promptometer is counting the tokens in the logs your AI coding agents keep on this computer. The first time can take up to a minute.</p>
      </Message>
    )
  }
  if (failed) {
    return <Message title="Your usage could not be read"><p>The reason is shown above. Press Refresh to try again.</p></Message>
  }
  return (
    <Message title="No agent usage found on this computer">
      <p>This page fills itself in after you use an AI coding agent here, such as Claude Code, Codex or Copilot. If you just used one, press Refresh.</p>
    </Message>
  )
}
