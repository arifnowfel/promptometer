import { useEffect, useMemo, useRef, useState } from 'react'
import type { BlockRow } from '../../shared/types.ts'
import { useApp } from '../state.tsx'
import { BlockTimeline, ChartCard, GaugeChart } from '../charts/index.ts'
import { blockLimit, blockUsage } from '../lib/blocks.ts'
import { formatCost, formatTokens, formatUsd } from '../lib/money.ts'
import { addTotals } from '../lib/money.ts'
import type { Totals } from '../lib/money.ts'
import { filterBlocks } from '../lib/select.ts'
import { NoClaudeData } from '../components/ClaudeOnly.tsx'
import { DataTable, usageColumns } from '../components/DataTable.tsx'
import type { Column } from '../components/DataTable.tsx'
import { NoUsage, savedNote } from '../components/usage.tsx'
import { Cost, csvTime, Figures, metricFormat, noPriceText, PageHead, Panel, limitPercent, SavedTag, timeLabel } from '../components/ui.tsx'
import { CostMethodNote } from './Projects.tsx'

const totalsOf = (b: BlockRow): Totals => ({
  input: b.input, output: b.output, cacheCreate: b.cacheCreate, cacheRead: b.cacheRead, tokens: b.total, cost: b.cost,
  // The report does not say how many tokens lack a price, only that some do.
  unpricedTokens: b.costComplete ? 0 : b.cost > 0 ? 1 : b.total,
})

export function Blocks() {
  const { snapshot, range, tz, now, settings, theme, route: { metric } } = useApp()
  const [selected, setSelected] = useState<{ id: string } | null>(null)
  const blocks = useMemo(() => filterBlocks(snapshot.blocks, range, tz), [snapshot, range, tz])
  const limit = blockLimit(snapshot.blocks, settings.blockTokenLimit)
  const active = snapshot.blocks.find((b) => b.active && Date.parse(b.end) > now.getTime())
  const picked = blocks.find((b) => b.id === selected?.id)
  const pickedPanel = useRef<HTMLDivElement>(null)
  // Runs on every selection, so choosing the same bar again brings its panel back into view.
  useEffect(() => { if (selected) pickedPanel.current?.scrollIntoView({ block: 'nearest' }) }, [selected])
  const value = (b: BlockRow) => (metric === 'cost' ? b.cost : b.total)

  const columns: Column<BlockRow>[] = [
    { key: 'start', label: 'Started', value: (b) => Date.parse(b.start), csv: (b) => csvTime(b.start, tz),
      cell: (b) => <>{timeLabel(b.start, tz)} {b.active && Date.parse(b.end) > now.getTime() && <span className="live">Now</span>} {b.fromHistory && <SavedTag />}</> },
    { key: 'end', label: 'Last used', value: (b) => Date.parse(b.actualEnd ?? b.end), csv: (b) => csvTime(b.actualEnd ?? b.end, tz), cell: (b) => timeLabel(b.actualEnd ?? b.end, tz) },
    { key: 'models', label: 'Models', value: (b) => b.models.join(', '), cell: (b) => <span className="clip wide" title={b.models.join(', ')}>{b.models.join(', ')}</span> },
    ...(limit === null ? [] : [{ key: 'limit', label: 'Of limit', numeric: true, value: (b: BlockRow) => blockUsage(b, limit).share ?? 0,
      cell: (b: BlockRow) => { const u = blockUsage(b, limit); return <span className={`level-${u.level}`}>{limitPercent(u.share ?? 0)}</span> },
      csv: (b: BlockRow) => Number((blockUsage(b, limit).share ?? 0).toFixed(4)) }]),
    ...usageColumns(totalsOf),
  ]

  return (
    <>
      <PageHead title="Blocks">
        Claude plans count usage in blocks. A block starts with your first message and lasts {settings.blockHours} hours, then the count starts again.
      </PageHead>
      {snapshot.blocks.length === 0 ? <NoClaudeData report="blocks" what="blocks" /> : (
        <>
          {active ? <ActiveBlock block={active} limit={limit} />
            : <section className="message"><h2>No block is running</h2><p>A new one starts the next time you use Claude Code.</p></section>}
          {blocks.length === 0 ? <NoUsage what="blocks" /> : (
            <>
              <ChartCard title="When you worked, and how much you used" fileName="blocks"
                caption={`Each bar is one block, and taller bars ${metric === 'cost' ? 'cost more' : 'used more tokens'}${metric === 'tokens' && limit !== null ? '. The line is your token limit' : ''}.${metric === 'cost' && blocks.some((b) => !b.costComplete) ? ' Some models have no price, so real costs are higher.' : ''} Select a block for its figures.`}
                table={{ headers: ['Started', 'Last used', 'Tokens', 'Estimated API cost'], rows: blocks.map((b) => [timeLabel(b.start, tz, 'numeric'), timeLabel(b.actualEnd ?? b.end, tz, 'numeric'), b.total, formatCost(totalsOf(b))]) }} emptyText={noPriceText(addTotals(blocks.map(totalsOf)), metric)}>
                <BlockTimeline timezone={tz} theme={theme} format={metricFormat(metric)} limit={metric === 'tokens' ? limit : null} onSelect={(id) => setSelected({ id })} selected={picked?.id ?? null}
                  blocks={blocks.map((b) => ({ id: b.id, start: b.start, end: b.end, value: value(b), active: b.active }))} />
              </ChartCard>
              {picked && (
                <div ref={pickedPanel}><Panel title={`Block from ${timeLabel(picked.start, tz)}`} note={`${picked === active ? `Still running, ends ${new Date(picked.end).toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' })}` : `Last used ${timeLabel(picked.actualEnd ?? picked.end, tz)}`}. Models: ${picked.models.join(', ') || 'none recorded'}.`}>
                  <BlockFigures block={picked} />
                </Panel></div>
              )}
              <Panel title="All blocks" note={<CostMethodNote />}>
                {savedNote(blocks)}
                <DataTable label="Blocks" rows={blocks} columns={columns} rowKey={(b) => b.id} initialSort={{ key: 'start', down: true }} fileName="all-blocks" />
              </Panel>
            </>
          )}
        </>
      )}
    </>
  )
}

function BlockFigures({ block }: { block: BlockRow }) {
  return (
    <Figures items={[
      { label: 'Estimated API cost', value: <Cost of={totalsOf(block)} /> },
      { label: 'Tokens', value: formatTokens(block.total) },
      { label: 'Input and output', value: formatTokens(block.input + block.output) },
      { label: 'Cache written and read', value: formatTokens(block.cacheCreate + block.cacheRead) },
    ]} />
  )
}

function ActiveBlock({ block, limit }: { block: BlockRow; limit: number | null }) {
  const { tz, now, theme } = useApp()
  const { share, projectedShare, level } = blockUsage(block, limit)
  const minutes = Math.max(0, Math.round((Date.parse(block.end) - now.getTime()) / 60_000))
  const left = minutes >= 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${minutes} min`
  const costNote = (cost: number, when: string) => (block.costComplete ? `about ${formatUsd(cost)} ${when}` : cost > 0 ? `at least ${formatUsd(cost)} ${when}` : undefined)
  const warning = level === 'over' ? 'This block has passed your token limit.'
    : projectedShare !== null && projectedShare >= 1 ? 'At this speed, this block will pass your token limit before it ends.'
      : level === 'warn' ? 'This block is close to your token limit.' : null
  return (
    <Panel title="Running now" note={`Started ${timeLabel(block.start, tz)} and ends ${timeLabel(block.end, tz)}, in ${left}.`}>
      {warning && <p className={`notice ${level === 'over' ? 'bad' : 'warn'}`}>{warning}</p>}
      <div className={limit !== null && level !== 'none' ? 'with-gauge' : undefined}>
        {limit !== null && level !== 'none' && (
          <GaugeChart value={block.total} max={limit} label="Block limit used" format={formatTokens} level={level} theme={theme} />
        )}
        <Figures items={[
          { label: 'Tokens so far', value: formatTokens(block.total), note: share === null ? 'Set a limit in Settings to get a warning' : `${limitPercent(share)} of your ${formatTokens(limit!)} limit` },
          { label: 'Estimated API cost so far', value: <Cost of={totalsOf(block)} /> },
          ...(block.burn ? [{ label: 'Current speed', value: `${formatTokens(block.burn.tokensPerMinute)} a minute`, note: costNote(block.burn.costPerHour, 'an hour') }] : []),
          ...(block.projection ? [{ label: 'If you keep this speed', value: `${formatTokens(block.projection.tokens)} tokens`, note: costNote(block.projection.cost, 'when the block ends') }] : []),
        ]} />
      </div>
    </Panel>
  )
}
