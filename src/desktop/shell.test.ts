import { beforeEach, expect, test, vi } from 'vitest'
import { daily, usage } from '../lib/samples.ts'
import { sendBudgetAlert, setAutostart, updateTray } from './shell.ts'

const invoke = vi.hoisted(() => vi.fn())
vi.mock('@tauri-apps/api/core', () => ({ invoke }))
const stored = new Map<string, string>()
beforeEach(() => {
  invoke.mockReset().mockResolvedValue(null)
  stored.clear()
  vi.stubGlobal('localStorage', { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => stored.set(k, v) })
})

const rows = [
  daily('2026-12-24', 'claude', usage('a', 1000, 70)),
  daily('2026-12-25', 'claude', usage('a', 1_500_000, 12.5)),
  daily('2026-12-25', 'codex', usage('b', 500_000, null)),
]
const evening = new Date('2026-12-25T23:59:00Z')

test("sends today's totals for all agents, and starts again after midnight", async () => {
  await updateTray(true, rows, evening, 'UTC')
  expect(invoke).toHaveBeenLastCalledWith('set_tray', { enabled: true, today: 'at least $12.50, 2M tokens' })
  await updateTray(true, rows, new Date('2026-12-26T00:00:10Z'), 'UTC')
  expect(invoke).toHaveBeenLastCalledWith('set_tray', { enabled: true, today: 'no usage yet' })
})

test('leaves out the cost when nothing used today has a price', async () => {
  await updateTray(true, [daily('2026-12-25', 'codex', usage('b', 5000, null))], evening, 'UTC')
  expect(invoke).toHaveBeenLastCalledWith('set_tray', { enabled: true, today: '5K tokens' })
})

test('explains when Windows refuses or ignores a change to starting with Windows', async () => {
  invoke.mockImplementation(async (command: string) => (command === 'get_autostart' ? true : null))
  await setAutostart(true)
  await expect(setAutostart(false)).rejects.toThrow('Windows did not let Promptometer turn off')
  invoke.mockRejectedValue('Access is denied.')
  await expect(setAutostart(true)).rejects.toThrow('Windows Settings, under Apps > Startup')
})

test('sends each alert once, also after a restart, and again for another budget', async () => {
  await sendBudgetAlert(rows, evening, 'UTC', null)
  await sendBudgetAlert(rows, evening, 'UTC', 1000)
  expect(invoke).not.toHaveBeenCalled()
  await sendBudgetAlert(rows, evening, 'UTC', 100)
  await sendBudgetAlert(rows, evening, 'UTC', 100)
  expect(invoke.mock.calls).toEqual([['notify', {
    title: 'At least 83% of your monthly budget is used', body: 'Estimated cost this month: at least $82.50 of your $100.00 budget.',
  }]])
  await sendBudgetAlert(rows, evening, 'UTC', 50)
  expect(invoke).toHaveBeenCalledTimes(2)
  await sendBudgetAlert(rows, evening, 'UTC', 100)
  expect(invoke).toHaveBeenCalledTimes(2)
})

test('does not send twice while the first is on its way, and tries again if it failed', async () => {
  invoke.mockRejectedValueOnce('no notifications')
  const first = sendBudgetAlert(rows, evening, 'UTC', 100)
  await sendBudgetAlert(rows, evening, 'UTC', 100)
  expect(invoke).toHaveBeenCalledTimes(1)
  await expect(first).rejects.toThrow('no notifications')
  await sendBudgetAlert(rows, evening, 'UTC', 100)
  expect(invoke).toHaveBeenCalledTimes(2)
})

test('ignores a damaged list of sent alerts', async () => {
  stored.set('promptometer-alerts', '{oops')
  await sendBudgetAlert(rows, evening, 'UTC', 100)
  expect(invoke).toHaveBeenCalledTimes(1)
})
