import { expect, test } from 'vitest'
import { blockLimit, blockUsage } from './blocks.ts'
import { block } from './samples.ts'

const active = block('2026-12-03T00:00:00Z', 900, { active: true, projection: { remainingMinutes: 60, cost: 2, tokens: 1200 } })
const blocks = [block('2026-12-01T00:00:00Z', 100), block('2026-12-02T00:00:00Z', 300), active]

test('limit', () => {
  expect(blockLimit(blocks, 'max')).toBe(300)
  expect(blockLimit([active], 'max')).toBeNull()
  expect(blockLimit([], 'max')).toBeNull()
  expect(blockLimit(blocks, 5000)).toBe(5000)
  expect(blockLimit(blocks, null)).toBeNull()
})
test('usage', () => {
  expect(blockUsage(active, 1000)).toEqual({ share: 0.9, projectedShare: 1.2, level: 'warn' })
  expect(blockUsage(blocks[0]!, 1000)).toEqual({ share: 0.1, projectedShare: null, level: 'ok' })
  expect(blockUsage(active, 900).level).toBe('over')
  expect(blockUsage(active, null)).toEqual({ share: null, projectedShare: null, level: 'none' })
})
