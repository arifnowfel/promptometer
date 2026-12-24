import { expect, test } from 'vitest'
import { AGENT_IDS, agentColor, agentName, modelColor } from './agents.ts'

test('all 20 agents have names and colours', () => {
  expect(AGENT_IDS).toHaveLength(20)
  for (const id of AGENT_IDS) {
    expect(agentName(id)).toBeTruthy()
    expect(agentColor(id, 'light')).toMatch(/^#[0-9a-f]{6}$/)
    expect(agentColor(id, 'dark')).not.toBe(agentColor(id, 'light'))
  }
  expect(agentName('claude')).toBe('Claude Code')
})
test('unknown agents get a readable name and a stable colour', () => {
  expect(agentName('my-new_agent')).toBe('My New Agent')
  expect(agentName('constructor')).toBe('Constructor')
  expect(agentName('')).toBe('Unknown agent')
  expect(agentColor('my-new_agent', 'dark')).toBe(agentColor('my-new_agent', 'dark'))
  expect(agentColor('my-new_agent', 'light')).not.toBe(agentColor('claude', 'light'))
})
test('the first 8 models never share a colour, in any order', () => {
  const models = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']
  for (const order of [models, [...models].reverse()]) {
    expect(new Set(models.map(m => modelColor(m, 'light', [...order, 'i', 'j']))).size).toBe(8)
  }
})
test('many models, or one not listed, still get a colour', () => {
  const models = Array.from({ length: 30 }, (_, i) => `model-${i}`)
  for (const m of [...models, 'other']) expect(modelColor(m, 'dark', models)).toMatch(/^#/)
  expect(modelColor('x', 'light')).toMatch(/^#/)
})
