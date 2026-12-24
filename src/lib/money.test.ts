import { expect, test } from 'vitest'
import { addTotals, cacheShare, formatCost, formatTokens, formatUsd, sumModels } from './money.ts'
import { usage } from './samples.ts'

const cost = (cost: number, tokens: number, unpricedTokens = 0) => formatCost({ cost, tokens, unpricedTokens })

test('sums models, with the part of a cost that is known', () => {
  const partly = { ...usage('b', 50, null), cost: 3 }
  expect(sumModels([usage('a', 100, 2), partly])).toEqual({
    input: 15, output: 30, cacheCreate: 45, cacheRead: 60, tokens: 150, cost: 5, unpricedTokens: 50,
  })
})
test('adds totals; empty input is zero', () => {
  const a = sumModels([usage('a', 100, 2)])
  const b = sumModels([usage('b', 100, null)])
  expect(addTotals([a, b])).toMatchObject({ tokens: 200, cost: 2, unpricedTokens: 100 })
  expect(addTotals([])).toEqual(sumModels([]))
  expect(sumModels([]).tokens).toBe(0)
})
test('formats cost honestly', () => {
  expect(cost(12.34, 100)).toBe('$12.34')
  expect(cost(12.34, 100, 10)).toBe('at least $12.34')
  expect(cost(0, 100, 100)).toBe('No price')
  expect(cost(0, 0)).toBe('$0.00')
  expect(cost(0.004, 5)).toBe('<$0.01')
})
test('formats dollars and tokens', () => {
  expect(formatUsd(1234.5)).toBe('$1,234.50')
  expect(formatUsd(-5)).toBe('-$5.00')
  expect([0, 999, 1200, 999_999, 3_400_000, 1_100_000_000].map(formatTokens))
    .toEqual(['0', '999', '1.2K', '1M', '3.4M', '1.1B'])
})
test('cache share ignores output', () => {
  expect(cacheShare({ input: 10, cacheCreate: 30, cacheRead: 60 })).toBe(0.6)
  expect(cacheShare({ input: 0, cacheCreate: 0, cacheRead: 0 })).toBeNull()
})
