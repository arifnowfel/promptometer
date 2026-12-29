import { useMemo } from 'react'
import { useApp } from '../state.tsx'
import { CalendarHeatmap, ChartCard, GaugeChart } from '../charts/index.ts'
import { agentColor, agentName, modelColor } from '../lib/agents.ts'
import { blockLimit, blockUsage } from '../lib/blocks.ts'
import { monthForecast } from '../lib/budget.ts'
import { compareRanges } from '../lib/compare.ts'
import { dayCount, dayInZone } from '../lib/dates.ts'
import { groupByAgent, groupByModel, groupByPeriod } from '../lib/group.ts'
import type { Group, Metric } from '../lib/group.ts'
import { buildInsights } from '../lib/insights.ts'
import { addTotals, cacheShare, formatCost, formatTokens, formatUsd } from '../lib/money.ts'
import { filterDaily } from '../lib/select.ts'
import { BarList, NoUsage, UsageTrend, useOpenPeriod } from '../components/usage.tsx'
import { Cost, dayLabel, limitPercent, metricFormat, metricOf, metricText, noPriceText, Panel, percent, rangeLabel, unpricedNote } from '../components/ui.tsx'

export function Overview({ onSettings }: { onSettings(): void }) {
  const { snapshot, settings, route, link, range, askedRange, tz, now, theme, models, daily, agentDaily } = useApp()
  const { metric, agent } = route
  const { weekStart, monthlyBudget } = settings
  const { historySince } = snapshot.meta
  const openPeriod = useOpenPeriod()

  const byAgent = useMemo(() => groupByAgent(daily), [daily])
  const byModel = useMemo(() => groupByModel(daily), [daily])
  const byDay = useMemo(() => groupByPeriod(daily, 'day', weekStart, range), [daily, weekStart, range])
  const total = addTotals(byAgent.map((g) => g.totals))
  const insights = useMemo(
    () => buildInsights({ daily: agentDaily, range, now, tz, weekStart, budget: agent ? null : monthlyBudget, historySince }),
    [agentDaily, range, now, tz, weekStart, agent, monthlyBudget, historySince],
  )
  const who = agent ? agentName(agent) : 'all agents'

  return (
    <>
      <h1 className="sr-only" tabIndex={-1}>Overview</h1>
      <section className="statement" aria-label="Your usage">
        <p className="statement-lead"><span>{rangeLabel(askedRange)}, {who}</span>{historySince && <span>History since {dayLabel(historySince)}</span>}</p>
        <div className="readout">
          <div>
            <p className="figure">{formatTokens(total.tokens)}</p>
            <p className="figure-name">tokens used</p>
            <Change metric="tokens" />
          </div>
          <div>
            <p className="figure"><Cost of={total} /></p>
            <p className="figure-name">estimated API cost</p>
            <Change metric="cost" />
          </div>
        </div>
        {total.tokens > 0 && <Meter groups={byAgent} />}
        <p className="note">
          Tokens are the small pieces of text a model reads and writes, about four characters each. The cost is what they
          would come to at pay-as-you-go API prices, so if you pay for a subscription your bill is different.
        </p>
      </section>
      <Readings onSettings={onSettings} />

      {daily.length === 0 ? <NoUsage /> : (
        <>
          <div className="split">
            <UsageTrend rows={daily} by={agent ? 'model' : 'agent'} title="Day by day" fileName="usage-by-day"
              caption={`${metric === 'cost' ? 'Estimated API cost' : 'Tokens'} each day, split by ${agent ? 'model' : 'agent'}.${unpricedNote(total, metric)}`} />
            <Panel title="Worth knowing">
              {insights.length ? <ul className="insights">{insights.map((text) => <li key={text}>{text}</li>)}</ul>
                : <p className="note">Patterns in your usage appear here once there are a few days to compare.</p>}
            </Panel>
          </div>
          <div className="halves wide-left">
            <ChartCard title="Heavy and light days" fileName="usage-calendar"
              caption={`${theme === 'dark' ? 'Brighter' : 'Darker'} squares are days with more ${metric === 'cost' ? 'cost' : 'tokens'}. Select one to see its sessions.${unpricedNote(total, metric)}`}
              table={{ headers: ['Day', metric === 'cost' ? 'Estimated API cost' : 'Tokens'], rows: byDay.map((g) => [g.key, metric === 'cost' ? formatCost(g.totals) : g.totals.tokens]) }} emptyText={noPriceText(total, metric)}>
              <CalendarHeatmap weekStart={weekStart} days={byDay.map((g) => ({ date: g.key, value: metricOf(g.totals, metric) }))}
                format={metricFormat(metric)} theme={theme} onSelect={(date) => openPeriod(date, 'day')} />
            </ChartCard>
            <Panel title="Top models" note={metric === 'tokens' ? 'Models that used the most tokens.' : `Models with the highest estimated cost.${byModel.some((g) => g.totals.cost === 0 && g.totals.unpricedTokens > 0) ? ' Models with no price are listed last.' : ''}`}>
              <BarList groups={topModels(byModel, metric)} href={(g) => link({ page: 'models', id: null, model: g.key })} color={(g) => modelColor(g.key, theme, models)} />
              {byModel.length > 6 && <p><a href={link({ page: 'models', id: null, model: null })}>See all {byModel.length} models</a></p>}
            </Panel>
          </div>
        </>
      )}
    </>
  )
}

const topModels = (groups: Group[], metric: Metric) =>
  [...groups].sort((a, b) => metricOf(b.totals, metric) - metricOf(a.totals, metric) || b.totals.tokens - a.totals.tokens).slice(0, 6)

function Change({ metric }: { metric: Metric }) {
  const { agentDaily, range, snapshot } = useApp()
  const { change, reason } = compareRanges(agentDaily, range, snapshot.meta.historySince, metric)
  const days = dayCount(range)
  const before = days === 1 ? 'the day before' : `the ${days} days before`
  if (change === null) return <p className="change">{reason}</p>
  const size = Math.round(Math.abs(change) * 100)
  return <p className="change">{size === 0 ? `Same as ${before}` : `${size.toLocaleString('en-US')}% ${change > 0 ? 'more' : 'less'} than ${before}`}</p>
}

/** One bar for the whole range, divided between agents and read against a ruler. */
function Meter({ groups }: { groups: Group[] }) {
  const { route: { metric }, link, theme } = useApp()
  const costTotal = groups.reduce((sum, g) => sum + g.totals.cost, 0)
  const by: Metric = metric === 'cost' && costTotal > 0 ? 'cost' : 'tokens'
  const sorted = [...groups].sort((a, b) => metricOf(b.totals, by) - metricOf(a.totals, by))
  const total = sorted.reduce((sum, g) => sum + metricOf(g.totals, by), 0)
  const shareText = (g: Group) => (by === 'cost' && g.totals.cost === 0 && g.totals.unpricedTokens > 0 ? 'No price' : percent(metricOf(g.totals, by) / total))
  return (
    <div className="meter">
      <p className="meter-title">Share of {by === 'cost' ? 'estimated cost' : 'tokens'} by agent</p>
      <div className="meter-bar" aria-hidden="true">
        {sorted.filter((g) => metricOf(g.totals, by) > 0).map((g) => (
          <span key={g.key} title={`${agentName(g.key)}: ${metricText(g.totals, by)}`}
            style={{ flexGrow: metricOf(g.totals, by) / total, background: agentColor(g.key, theme) }} />
        ))}
      </div>
      <div className="meter-scale" aria-hidden="true"><span>0%</span><span>25%</span><span>50%</span><span>75%</span><span>100%</span></div>
      <ul className="meter-key" aria-label={`Share of ${by === 'cost' ? 'cost' : 'tokens'} by agent`}>
        {sorted.map((g) => (
          <li key={g.key}>
            <span className="swatch" style={{ background: agentColor(g.key, theme) }} />
            <a href={link({ page: 'agents', id: g.key, agent: null })}>{agentName(g.key)}</a> {shareText(g)}
          </li>
        ))}
      </ul>
    </div>
  )
}

function Readings({ onSettings }: { onSettings(): void }) {
  const { snapshot, settings, now, tz, theme, agentDaily, daily, link, route: { agent } } = useApp()
  const today = dayInZone(now, tz)
  const todayTotals = addTotals(groupByAgent(filterDaily(agentDaily, { from: today, to: today }, null)).map((g) => g.totals))
  const month = monthForecast(snapshot.daily, now, tz, settings.monthlyBudget)
  const budget = settings.monthlyBudget
  const untracked = budget !== null && month.spent.cost === 0 && month.spent.unpricedTokens > 0
  const gauge = budget !== null && month.level !== 'none' && !untracked ? { max: budget, level: month.level } : null
  const block = snapshot.blocks.find((b) => b.active && Date.parse(b.end) > now.getTime())
  const usage = block && blockUsage(block, blockLimit(snapshot.blocks, settings.blockTokenLimit))
  const share = cacheShare(addTotals(groupByAgent(daily).map((g) => g.totals)))
  const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' })

  return (
    <section className="readings" aria-label="Right now">
      <div>
        <h2>Today</h2>
        <p className="reading"><Cost of={todayTotals} /></p>
        <p className="note">{todayTotals.tokens ? `${formatTokens(todayTotals.tokens)} tokens${agent ? ` with ${agentName(agent)}` : ''} so far` : 'Nothing used yet'}</p>
      </div>
      <div className={gauge ? 'reading-budget' : undefined}>
        <div>
          <h2>This month{agent ? ', all agents' : ''}</h2>
          <p className="reading"><Cost of={month.spent} /></p>
          {untracked && <p className="note">Your {formatUsd(budget)} budget cannot be tracked, because the models you used this month have no price.</p>}
          {budget !== null && month.share !== null && !untracked && (
            <p className={`note level-${month.level}`}>
              {month.level === 'over' ? `Over your ${formatUsd(budget)} budget` : `${month.spent.unpricedTokens ? 'At least ' : ''}${limitPercent(month.share)} of your ${formatUsd(budget)} budget${month.level === 'warn' ? ', so it is nearly used up' : ''}`}
            </p>
          )}
          {month.forecast !== null && <p className="note">Heading for {month.spent.unpricedTokens ? 'at least' : 'about'} {formatUsd(month.forecast)} by the end of the month</p>}
          {budget === null && <button type="button" className="link-button" onClick={onSettings}>Set a monthly budget</button>}
        </div>
        {gauge && (
          <GaugeChart value={month.spent.cost} max={gauge.max} partial={month.spent.unpricedTokens > 0} label="Monthly budget used" format={formatUsd} level={gauge.level} theme={theme} />
        )}
      </div>
      {block && (
        <div>
          <h2><a href={link({ page: 'blocks', id: null, model: null })}>Current Claude block</a></h2>
          <p className="reading">{formatTokens(block.total)} <small>tokens</small></p>
          {usage?.share != null && <p className={`note level-${usage.level}`}>{limitPercent(usage.share)} of your limit</p>}
          <p className="note">
            Claude counts usage in {settings.blockHours}-hour blocks. This one ends at {clock(block.end)}.
          </p>
        </div>
      )}
      {share !== null && (
        <div>
          <h2>Read from cache</h2>
          <p className="reading">{percent(share)}</p>
          <p className="note">of the text sent to models in the selected dates was already stored from earlier, which costs less than new text.</p>
        </div>
      )}
    </section>
  )
}
