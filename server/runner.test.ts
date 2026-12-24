import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { runCcusage } from './runner.ts'
import { FAKE } from './testing.ts'

vi.setConfig({ testTimeout: 30_000 }) // tests start several processes, which is slow on a busy computer
const ARGS = ['blocks', '--json', '--session-length', '5']
const run = (args = ARGS, timeoutMs = 20_000) => runCcusage(args, timeoutMs)
beforeEach(() => { vi.stubEnv('AUD_CCUSAGE_BIN', FAKE) })
afterEach(() => { vi.unstubAllEnvs() })

test('returns the output of a finished run', async () => {
  vi.stubEnv('FAKE_MODE', 'nopricing')
  const result = await run([...ARGS, '--no-offline'])
  expect(result).toMatchObject({ status: 'done', code: 0, stdout: expect.stringContaining('"blocks"'), stderr: expect.stringContaining('using embedded pricing') })
})

test('stops a run that takes too long', async () => {
  vi.stubEnv('FAKE_MODE', 'slow')
  expect(await run(ARGS, 200)).toEqual({ status: 'timeout' })
})

test('returns the exit code and what ccusage said', async () => {
  vi.stubEnv('FAKE_MODE', 'error')
  expect(await run()).toMatchObject({ status: 'done', code: 1, stderr: expect.stringContaining('could not read the sample logs') })
})

test('reports a missing program', async () => {
  vi.stubEnv('AUD_CCUSAGE_BIN', 'no-such-program-here')
  expect(await run()).toEqual({ status: 'missing' })
})

test('finds the installed native program', async () => {
  vi.stubEnv('AUD_CCUSAGE_BIN', '')
  const result = await run(['daily', '--json', '--offline', '--since', '2000-01-01', '--until', '2000-01-02'])
  expect(result).toMatchObject({ status: 'done', code: 0, stdout: expect.stringContaining('"daily"') })
})
