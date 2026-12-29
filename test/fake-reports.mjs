// Invented ccusage reports in the real JSON shapes, without any Node API. fake-ccusage.mjs prints them.

/** Which of the four reports the arguments ask for. */
export function reportName(args) {
  return args[0] === 'blocks' ? 'blocks' : args[0] === 'daily' ? 'usage' : args[1] === 'session' ? 'claudeSessions' : 'projects'
}

export function fakeReport(args, mode = 'normal') {
  const flag = name => args[args.indexOf(name) + 1]
  const HOUR = 3_600_000
  const DAY = 24 * HOUR
  const now = Date.now()
  const timezone = args.includes('--timezone') ? flag('--timezone') : 'UTC'
  const dayFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: timezone })
  const day = time => dayFormat.format(time)
  const offline = args.includes('--offline') || mode === 'nopricing'
  const costFactor = args.includes('--mode') && flag('--mode') === 'display' ? 0.9 : 1

  // Dollars per million tokens; null is never priced, 'live' is unknown to offline prices.
  const AGENTS = {
    claude: [['claude-opus-5-6', 5, 'live'], ['claude-haiku-5-5', 1]],
    codex: [['gpt-6-codex', 3]],
    copilot: [['gpt-6-mini', 0.5]],
    antigravity: [['gemini-mystery', null]],
    newagent: [['brand-new-model', 2]],
    ...(mode === 'undated' && { gemini: [['gemini-3-pro', 2]] }), // ccusage gives its sessions no time
  }
  const PROJECTS = ['sample-shop', 'sample-blog', '=<b>x</b>,"q"']

  const events = []
  function addEvents(agent, d, time) {
    AGENTS[agent].forEach(([model, price, live], i) => {
      const size = 1 + ((d * 7 + agent.length * 3 + i * 5) % 11)
      const m = {
        modelName: model,
        inputTokens: size * 1000,
        outputTokens: size * 700,
        cacheCreationTokens: agent === 'claude' ? size * 4000 : 0,
        cacheReadTokens: size * 60000,
      }
      const unpriced = price === null || (offline && live)
      m.cost = unpriced ? 0 : ((sumFields(m) * price) / 1e6) * costFactor
      if (unpriced) m.missingPricing = true
      const project = PROJECTS[d % 3]
      events.push({
        agent, project, time, m,
        session: `${agent}-sample-${Math.floor(d / 7)}-${d % 3}`,
        // like Antigravity, whose totals include tokens that no field reports
        extra: agent === 'antigravity' ? size * 100 : 0,
      })
    })
  }
  function sumFields(m) {
    return m.inputTokens + m.outputTokens + m.cacheCreationTokens + m.cacheReadTokens
  }

  if (mode !== 'empty') {
    const today = Date.parse(`${day(now)}T12:00:00Z`)
    for (let d = 99; d >= 0; d--) {
      Object.keys(AGENTS).forEach((agent, i) => {
        if (mode === 'single' && agent !== 'codex') return
        if (d % (i + 1) !== 0) return
        if (d > 0) return addEvents(agent, d, today - d * DAY)
        const start = Math.floor(now / (HOUR / 2)) * (HOUR / 2)
        addEvents(agent, 0, start)
        addEvents(agent, 0, now)
      })
    }
  }

  function groupBy(list, key) {
    const groups = new Map()
    for (const item of list) groups.set(key(item), [...(groups.get(key(item)) ?? []), item])
    return [...groups]
  }

  function usage(list) {
    const modelBreakdowns = groupBy(list, e => e.m.modelName).map(([, same]) => {
      const total = { ...same[0].m }
      for (const { m } of same.slice(1)) for (const k in m) if (typeof m[k] === 'number') total[k] += m[k]
      return total
    })
    const sum = field => modelBreakdowns.reduce((a, m) => a + m[field], 0)
    return {
      inputTokens: sum('inputTokens'), outputTokens: sum('outputTokens'),
      cacheCreationTokens: sum('cacheCreationTokens'), cacheReadTokens: sum('cacheReadTokens'),
      totalTokens: list.reduce((a, e) => a + sumFields(e.m) + e.extra, 0),
      totalCost: sum('cost'), modelsUsed: modelBreakdowns.map(m => m.modelName), modelBreakdowns,
    }
  }

  const iso = time => new Date(time).toISOString()
  const times = list => [Math.min(...list.map(e => e.time)), Math.max(...list.map(e => e.time))].map(iso)
  const claude = events.filter(e => e.agent === 'claude')

  function blocks() {
    const length = Number(flag('--session-length')) * HOUR
    const result = []
    for (const e of claude) {
      const last = result.at(-1)
      if (last && e.time < last.start + length) last.list.push(e)
      else result.push({ start: e.time, list: [e] })
    }
    return result.flatMap(({ start, list }, i) => {
      const u = usage(list)
      const end = start + length
      const isActive = now < end
      const minutes = Math.max(1, (now - start) / 60000)
      const left = Math.round((end - now) / 60000)
      const block = {
        id: iso(start), startTime: iso(start), endTime: iso(end), actualEndTime: times(list)[1], isActive, isGap: false,
        entries: list.length, models: u.modelsUsed, totalTokens: u.totalTokens, costUSD: u.totalCost,
        tokenCounts: {
          inputTokens: u.inputTokens, outputTokens: u.outputTokens,
          cacheCreationInputTokens: u.cacheCreationTokens, cacheReadInputTokens: u.cacheReadTokens,
        },
        burnRate: isActive ? { costPerHour: (u.totalCost / minutes) * 60, tokensPerMinute: u.totalTokens / minutes } : null,
        projection: isActive ? {
          remainingMinutes: left,
          totalCost: u.totalCost * (1 + left / minutes),
          totalTokens: Math.round(u.totalTokens * (1 + left / minutes)),
        } : null,
      }
      const next = result[i + 1]
      if (!next) return [block]
      return [block, {
        id: `gap-${iso(end)}`, startTime: iso(end), endTime: iso(next.start), actualEndTime: null, isActive: false, isGap: true,
        entries: 0, models: [], totalTokens: 0, costUSD: 0, burnRate: null, projection: null,
        tokenCounts: { inputTokens: 0, outputTokens: 0, cacheCreationInputTokens: 0, cacheReadInputTokens: 0 },
      }]
    })
  }

  const reports = {
    usage: () => ({
      daily: groupBy(events, e => day(e.time)).map(([period, list]) => ({
        agent: 'all', period, ...usage(list),
        agents: groupBy(list, e => e.agent).map(([agent, own]) => ({ agent, ...usage(own) })),
      })),
      session: groupBy(events, e => e.session).map(([period, list]) => ({
        agent: list[0].agent, period, ...usage(list), ...(list[0].agent !== 'gemini' && { metadata: { lastActivity: times(list)[1] } }),
      })),
      totals: usage(events),
    }),
    claudeSessions: () => ({
      sessions: groupBy(claude, e => e.session).map(([sessionId, list]) => ({
        sessionId, projectPath: list[0].project, firstActivity: times(list)[0], lastActivity: times(list)[1], ...usage(list),
      })),
    }),
    projects: () => claude.length === 0 ? { daily: [], totals: {} } : ({
      projects: Object.fromEntries(groupBy(claude, e => e.project).map(([project, list]) => [
        project, groupBy(list, e => day(e.time)).map(([date, own]) => ({ date, project, ...usage(own) })),
      ])),
    }),
    blocks: () => ({ blocks: blocks() }),
  }
  return reports[reportName(args)]()
}
