import { expect, test } from 'vitest'
import { keepDataOptions, usableConfig } from './config.ts'

test('keeps only data sources and prices, at every level', () => {
  const pricingOverrides = { m: { inputCostPerToken: 1 } }
  const noise = { mode: 'display', noCost: true, jq: '.', since: '20260101', project: 'x', projectAliases: { speed: 'x' }, active: true }
  expect(keepDataOptions({
    $schema: 'x',
    defaults: { ...noise, pricingOverrides },
    commands: { blocks: { ...noise, recent: true }, 'claude daily': { ...noise, pricingOverrides } },
    claude: { defaults: noise, commands: { daily: { ...noise, pricingOverrides } } },
    codex: { defaults: { speed: 'fast', timezone: 'UTC' } },
    openclaw: { defaults: { openClawPath: './claw' } },
    pi: { stores: [{ name: 's', path: './p' }], defaults: { piPath: 'a', piAgentDir: 'b', debug: true } },
  })).toEqual({
    defaults: { pricingOverrides },
    commands: { blocks: {}, 'claude daily': { pricingOverrides } },
    claude: { defaults: {}, commands: { daily: { pricingOverrides } } },
    codex: { defaults: { speed: 'fast' } },
    openclaw: { defaults: { openClawPath: './claw' } },
    pi: { stores: [{ name: 's', path: './p' }], defaults: { piPath: 'a', piAgentDir: 'b' } },
  })
})

test('uses the first valid config, as ccusage does', () => {
  const price = (n: number) => JSON.stringify({ defaults: { pricingOverrides: { m: { inputCostPerToken: n } } } })
  expect(usableConfig(['{ broken', '[]', 'null', price(1), price(2)])).toBe(price(1))
  expect(usableConfig(['{}', price(2)])).toBe('{}')
  expect(usableConfig([])).toBe('{}')
})
