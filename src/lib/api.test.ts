import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '../../shared/types.ts'

const invoke = vi.hoisted(() => vi.fn())
vi.mock('@tauri-apps/api/core', () => ({ invoke }))
const fetched = vi.fn()

beforeEach(() => {
  vi.resetModules()
  invoke.mockReset()
  fetched.mockReset()
  vi.stubGlobal('fetch', fetched)
})
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

const load = async (mode: string) => {
  vi.stubEnv('MODE', mode)
  return (await import('./api.ts')).api
}

test('the web version asks its server and never the app shell', async () => {
  fetched.mockImplementation(async () => Response.json(DEFAULT_SETTINGS))
  const api = await load('production')
  expect(await api.getSettings()).toEqual(DEFAULT_SETTINGS)
  await api.putSettings({ privacy: true })
  expect(fetched).toHaveBeenLastCalledWith('/api/settings', expect.objectContaining({ method: 'PUT', body: '{"privacy":true}' }))
  expect(invoke).not.toHaveBeenCalled()
})

test('the web version shows the message from its server', async () => {
  fetched.mockImplementation(async () => Response.json({ error: 'Choose a timezone.' }, { status: 400 }))
  await expect((await load('production')).putSettings({})).rejects.toThrow('Choose a timezone.')
  fetched.mockRejectedValue(new TypeError('Failed to fetch'))
  await expect((await load('production')).getSnapshot()).rejects.toThrow('Promptometer is not answering.')
})

test('the app calls its shell and makes no requests', async () => {
  invoke.mockImplementation(async (command: string) => (command === 'read_settings' ? JSON.stringify({ ...DEFAULT_SETTINGS, theme: 'dark' }) : null))
  const api = await load('app')
  expect(await api.getSettings()).toEqual({ ...DEFAULT_SETTINGS, theme: 'dark' })
  await api.putSettings({ privacy: true })
  const saved = invoke.mock.calls.find(([command]) => command === 'write_settings')
  expect(JSON.parse(saved![1].text)).toEqual({ ...DEFAULT_SETTINGS, theme: 'dark', privacy: true })
  expect(fetched).not.toHaveBeenCalled()
})

test('the app explains an invalid setting, and hides technical errors', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  invoke.mockResolvedValue(null)
  const api = await load('app')
  await expect(api.putSettings({ blockHours: 99 })).rejects.toThrow('Block length must be a whole number')
  invoke.mockImplementation(async (command: string) => { if (command === 'clear_history') throw 'disk I/O error (os error 5)'; return null })
  await expect(api.deleteHistory()).rejects.toThrow('could not be deleted')
  const answers: Record<string, unknown> = {
    read_user_configs: [], write_config: 'config.json', save_history: 'saved',
    load_history: Array.from({ length: 4 }, () => ({ rows: [], savedAt: null })),
  }
  invoke.mockImplementation(async (command: string) => {
    if (command === 'run_ccusage') throw 'os error 5'
    return answers[command] ?? null
  })
  const { meta } = await api.refresh()
  expect(meta.reports.usage.error).toBe('Something went wrong. Restart Promptometer, then try again.')
  invoke.mockRejectedValue('os error 5')
  await expect(api.refresh()).rejects.toThrow('Something went wrong. Restart Promptometer')
})
