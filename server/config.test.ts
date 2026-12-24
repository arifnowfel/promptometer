import { existsSync, mkdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { beforeEach, expect, test, vi } from 'vitest'
import { usableConfig } from '../core/config.ts'
import { readReport } from '../core/errors.ts'
import { readUserConfigs, writeConfig } from './config.ts'
import { runCcusage } from './runner.ts'
import { tempDir } from './testing.ts'

vi.setConfig({ testTimeout: 30_000 })
let dir: string
const at = (...parts: string[]) => join(dir, ...parts)
function put(file: string, content: unknown) {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content))
}
const price = (n: number) => ({ defaults: { pricingOverrides: { m: { inputCostPerToken: n } } } })
const prepareConfig = (dataDir: string, env?: NodeJS.ProcessEnv, cwd?: string) => writeConfig(dataDir, usableConfig(readUserConfigs(env, cwd)))
const run = async (args: string[]) => readReport(await runCcusage(args, 60_000))
const prepared = (env: NodeJS.ProcessEnv = {}) =>
  JSON.parse(readFileSync(prepareConfig(at('data'), { HOME: at('home'), ...env }, at('cwd')), 'utf8'))
beforeEach(() => { dir = tempDir() })

test('finds the config in the order ccusage does', () => {
  expect(prepared()).toEqual({})
  put(at('home/.claude/ccusage.json'), price(3))
  expect(prepared()).toEqual(price(3))
  put(at('home/.config/claude/ccusage.json'), price(2))
  expect(prepared()).toEqual(price(2))
  expect(prepared({ XDG_CONFIG_HOME: at('xdg') })).toEqual(price(3))
  put(at('custom/ccusage.json'), price(4))
  expect(prepared({ CLAUDE_CONFIG_DIR: ` ${at('none')} , ${at('custom/projects')}` })).toEqual(price(4))
  expect(prepared({ CLAUDE_CONFIG_DIR: at('none') })).toEqual({})
  put(at('cwd/.ccusage/ccusage.json'), price(1))
  expect(prepared({ CLAUDE_CONFIG_DIR: at('custom') })).toEqual(price(1))
})

test.each(['{ broken', '[]', 'null'])('skips an unreadable config, as ccusage does: %s', text => {
  put(at('cwd/.ccusage/ccusage.json'), text)
  expect(prepared()).toEqual({})
  put(at('home/.claude/ccusage.json'), price(3))
  expect(prepared()).toEqual(price(3))
  expect(readFileSync(at('cwd/.ccusage/ccusage.json'), 'utf8')).toBe(text)
})

test('still works when the data folder cannot be written', () => {
  put(at('file'), 'x')
  put(at('home/.claude/ccusage.json'), price(3))
  expect(JSON.parse(readFileSync(prepareConfig(at('file/data'), { HOME: at('home') }, at('cwd')), 'utf8'))).toEqual(price(3))
})

test('removes old copies but keeps recent ones', () => {
  put(at('data/ccusage-config-aaa.json'), '{}')
  put(at('data/ccusage-config-bbb.json'), '{}')
  utimesSync(at('data/ccusage-config-aaa.json'), 1, 1)
  prepared()
  expect([existsSync(at('data/ccusage-config-aaa.json')), existsSync(at('data/ccusage-config-bbb.json'))]).toEqual([false, true])
})

test('real ccusage: a mistake in the config points to the user\'s own file', async () => {
  put(at('home/.claude/ccusage.json'), { defaults: { pricingOverrides: { m: { inputCostPerToken: 'abc' } } } })
  const config = prepareConfig(at('data'), { HOME: at('home') }, at('cwd'))
  vi.stubEnv('AUD_CCUSAGE_BIN', '')
  try {
    await expect(run(['daily', '--json', '--offline', '--config', config]))
      .rejects.toThrow(/^Your own ccusage settings file \(ccusage\.json\) has a mistake: defaults\.pricingOverrides/)
  } finally {
    vi.unstubAllEnvs()
  }
})

test('real ccusage: filters in a config are ignored and prices are respected', async () => {
  const line = (model: string, id: string) => JSON.stringify({
    timestamp: '2026-01-02T10:00:00.000Z', sessionId: 's', version: '1.0.0', requestId: id,
    message: { id, model, usage: { input_tokens: 1000, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } },
  })
  put(at('home/.claude/projects/p/s.jsonl'), `${line('sample-model', 'a')}\n`)
  put(at('home/.claude/ccusage.json'), {
    defaults: { mode: 'display', noCost: true, since: '20270101', pricingOverrides: { 'sample-model': { inputCostPerToken: 0.5 } } },
    commands: { blocks: { active: true, jq: '.x' } },
  })
  vi.stubEnv('HOME', at('home'))
  vi.stubEnv('USERPROFILE', at('home'))
  vi.stubEnv('CLAUDE_CONFIG_DIR', at('home/.claude'))
  vi.stubEnv('AUD_CCUSAGE_BIN', '')
  try {
    const config = ['--config', prepareConfig(at('data')), '--offline']
    const usage = (await run(['daily', '--json', '--by-agent', '--sections', 'daily,session', ...config])).json as any
    expect(usage.daily[0].totalCost).toBe(500)
    expect(((await run(['blocks', '--json', ...config])).json as any).blocks[0].costUSD).toBe(500)
  } finally {
    vi.unstubAllEnvs()
  }
})
