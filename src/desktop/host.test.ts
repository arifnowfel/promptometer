import { beforeEach, expect, test, vi } from 'vitest'
import { desktopHost } from './host.ts'

const invoke = vi.hoisted(() => vi.fn())
vi.mock('@tauri-apps/api/core', () => ({ invoke }))
beforeEach(() => { invoke.mockReset().mockResolvedValue(null) })

test('passes arguments under the names the commands expect', async () => {
  await desktopHost.runCcusage(['daily', '--json'], 45_000)
  await desktopHost.writeConfig('{}')
  await desktopHost.loadHistory([{ kind: 'daily', context: 'UTC' }])
  await desktopHost.saveHistory([])
  expect(invoke.mock.calls).toEqual([
    ['run_ccusage', { args: ['daily', '--json'], timeoutMs: 45_000 }],
    ['write_config', { text: '{}' }],
    ['load_history', { wanted: [{ kind: 'daily', context: 'UTC' }] }],
    ['save_history', { changes: [] }],
  ])
})

test('turns a rejected command into an Error', async () => {
  invoke.mockRejectedValue('history.db is locked')
  await expect(desktopHost.clearHistory()).rejects.toEqual(new Error('history.db is locked'))
})
