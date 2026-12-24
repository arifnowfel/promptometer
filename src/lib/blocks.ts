import type { BlockRow, Settings } from '../../shared/types.ts'
import { levelOf, type Level } from './budget.ts'

/** Token limit to measure blocks against; 'max' = the largest finished block. */
export function blockLimit(blocks: BlockRow[], setting: Settings['blockTokenLimit']): number | null {
  if (setting !== 'max') return setting
  const largest = Math.max(0, ...blocks.filter(b => !b.active).map(b => b.total))
  return largest || null
}
/** Shares are fractions of the limit; level uses the tokens so far. projectedShare only for active blocks. */
export function blockUsage(block: BlockRow, limit: number | null): { share: number | null; projectedShare: number | null; level: Level } {
  if (!limit) return { share: null, projectedShare: null, level: 'none' }
  const share = block.total / limit
  const projectedShare = block.active && block.projection ? block.projection.tokens / limit : null
  return { share, projectedShare, level: levelOf(share) }
}
