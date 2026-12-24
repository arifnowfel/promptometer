import type { Dashboard } from '../../core/dashboard.ts'

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await fetch(path, init)
  } catch {
    throw new Error('Promptometer is not answering. Check that it is still running, then press Refresh.')
  }
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok || body === null) {
    const message = (body as { error?: unknown } | null)?.error
    throw new Error(typeof message === 'string' ? message : 'Promptometer gave an answer this page could not read. Restart it, then press Refresh.')
  }
  return body as T
}

/** The web version asks its server. */
const http = (): Dashboard => ({
  getSnapshot: () => call('/api/snapshot'),
  refresh: () => call('/api/refresh', { method: 'POST' }),
  getSettings: () => call('/api/settings'),
  deleteHistory: () => call('/api/history', { method: 'DELETE' }),
  putSettings: (changes) => call('/api/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(changes),
  }),
})

/** The app runs the same logic inside its window. */
function desktop(): Dashboard {
  const loaded = import('../desktop/dashboard.ts').then((m) => m.dashboard)
  return {
    getSnapshot: async () => (await loaded).getSnapshot(),
    refresh: async () => (await loaded).refresh(),
    getSettings: async () => (await loaded).getSettings(),
    putSettings: async (changes) => (await loaded).putSettings(changes),
    deleteHistory: async () => (await loaded).deleteHistory(),
  }
}

// Written out here, not imported, so that each build leaves the other version's code out.
export const api = import.meta.env.MODE === 'app' ? desktop() : http()
