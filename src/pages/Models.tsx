import { useMemo } from 'react'
import { useApp } from '../state.tsx'
import { ChartCard, SankeyChart } from '../charts/index.ts'
import { agentColor, agentName, modelColor } from '../lib/agents.ts'
import { groupByAgent, groupByModel, tokenFlow } from '../lib/group.ts'
import { addTotals, formatTokens } from '../lib/money.ts'
import { BarList, figuresFor, ModelTable, NoUsage, UsageTrend } from '../components/usage.tsx'
import { Figures, PageHead, Panel, unpricedNote } from '../components/ui.tsx'

export function Models() {
  const { route, daily, theme, models, go } = useApp()
  const groups = useMemo(() => groupByModel(daily), [daily])
  const flow = useMemo(() => tokenFlow(daily), [daily])
  const openNode = (id: string) => {
    const node = flow.nodes.find((n) => n.id === id)
    if (node?.kind === 'agent') go({ page: 'agents', id: node.key, agent: null })
    if (node?.kind === 'model') go({ model: node.key })
  }
  const names = new Map(flow.nodes.map((n) => [n.id, n.name]))
  const unpriced = groups.filter((g) => g.totals.unpricedTokens > 0)
  const total = addTotals(groups.map((g) => g.totals))
  if (route.model) return <ModelDetail model={route.model} />

  return (
    <>
      <PageHead title="Models">A model is the AI that does the work. Each agent can use several, at very different prices.</PageHead>
      {groups.length === 0 ? <NoUsage /> : (
        <>
          <ChartCard title="Where your tokens go" fileName="token-flow"
            caption="Read left to right: the agent you used, the model it called, and the kind of token. Wider bands mean more tokens. Select an agent or model to open it."
            table={{ headers: ['From', 'To', 'Tokens'], rows: flow.links.map((l) => [names.get(l.source) ?? '', names.get(l.target) ?? '', l.value]) }}>
            <SankeyChart onSelect={openNode} links={flow.links} format={formatTokens} theme={theme}
              nodes={flow.nodes.map((n) => ({
                id: n.id, name: n.name,
                color: n.kind === 'agent' ? agentColor(n.key, theme) : n.kind === 'model' ? modelColor(n.key, theme, models) : undefined,
              }))} />
          </ChartCard>
          <Panel title="Compare models" note="Input is new text sent to the model and output is its reply. Cache is text it keeps for reuse, which is cheap to read. Cost per million tokens is your average across all of these.">
            <ModelTable rows={daily} label="Models compared" fileName="models" compare />
          </Panel>
          {unpriced.length > 0 && (
            <Panel title="Models with no price" note="ccusage has no price for these, so their tokens are counted but their cost is unknown. Totals that include them say “at least”.">
              <ul className="plain">{unpriced.map((g) => <li key={g.key}><strong>{g.key}</strong> {formatTokens(g.totals.unpricedTokens)} tokens</li>)}</ul>
            </Panel>
          )}
          <UsageTrend rows={daily} by="model" title="Models day by day" fileName="models-by-day" caption={`When you used each model.${unpricedNote(total, route.metric)}`} />
        </>
      )}
    </>
  )
}

function ModelDetail({ model }: { model: string }) {
  const { route, daily, link, theme } = useApp()
  const rows = useMemo(
    () => daily.map((r) => ({ ...r, models: r.models.filter((m) => m.model === model) })).filter((r) => r.models.length > 0),
    [daily, model],
  )
  const agents = groupByAgent(rows)
  const total = addTotals(agents.map((g) => g.totals))
  return (
    <>
      <PageHead title={model} back={{ href: link({ model: null }), label: 'All models' }} />
      {rows.length === 0
        ? <section className="message"><h2>Not used in these dates</h2><p>Try a longer date range, or choose All agents.</p></section>
        : (
          <>
            <Figures items={figuresFor(total)} />
            <div className="split">
              <UsageTrend rows={rows} by="agent" title="Day by day" fileName="model-by-day" caption={`Use of this model each day, split by agent.${unpricedNote(total, route.metric)}`} />
              <Panel title="Used by"><BarList groups={agents} name={(g) => agentName(g.key)} color={(g) => agentColor(g.key, theme)} href={(g) => link({ page: 'agents', id: g.key, agent: null, model: null })} /></Panel>
            </div>
          </>
        )}
    </>
  )
}
