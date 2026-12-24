import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import { trayOn } from './lib/tray.ts'
import { AppStateProvider } from './state.tsx'
import './styles.css'

if (import.meta.env.MODE === 'app' && trayOn()) import('./desktop/shell.ts').then((shell) => shell.startTray()).catch(console.error)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppStateProvider>
      <App />
    </AppStateProvider>
  </StrictMode>,
)
