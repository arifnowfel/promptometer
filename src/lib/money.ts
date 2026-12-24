import type { ModelUsage } from '../../shared/types.ts'

export interface Totals {
  input: number
  output: number
  cacheCreate: number
  cacheRead: number
  tokens: number
  /** USD, as far as it is known */
  cost: number
  /** tokens whose cost is unknown, or known only in part: a cost worked out earlier is kept when prices are missing */
  unpricedTokens: number
}

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })

export function sumModels(models: ModelUsage[]): Totals {
  return addTotals(models.map(m => ({
    input: m.input, output: m.output, cacheCreate: m.cacheCreate, cacheRead: m.cacheRead, tokens: m.total,
    cost: m.cost, unpricedTokens: m.priced ? 0 : m.total,
  })))
}
export function addTotals(list: Totals[]): Totals {
  const sum: Totals = { input: 0, output: 0, cacheCreate: 0, cacheRead: 0, tokens: 0, cost: 0, unpricedTokens: 0 }
  for (const t of list) for (const k of Object.keys(sum) as (keyof Totals)[]) sum[k] += t[k]
  return sum
}
export function formatCost(t: { cost: number; tokens: number; unpricedTokens: number }): string {
  if (t.unpricedTokens === 0) return formatUsd(t.cost)
  return t.cost > 0 ? `at least ${formatUsd(t.cost)}` : 'No price'
}
export function formatUsd(n: number): string {
  return n > 0 && n < 0.01 ? '<$0.01' : usd.format(n)
}
export function formatTokens(n: number): string {
  return compact.format(n)
}
/** Cache reads as a 0..1 share of input-side tokens; null when there are none. */
export function cacheShare(t: Pick<Totals, 'input' | 'cacheCreate' | 'cacheRead'>): number | null {
  const inputSide = t.input + t.cacheCreate + t.cacheRead
  return inputSide > 0 ? t.cacheRead / inputSide : null
}

/** For budgets and limits: 79.7% must not read as 80%, nor 99.8% as 100%, because warnings start there. */
export const limitShare = (share: number) =>
  [0.8, 1].some((limit) => share < limit && Math.round(share * 100) >= limit * 100) ? Math.floor(share * 100) / 100 : share
