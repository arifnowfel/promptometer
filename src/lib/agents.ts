export type Theme = 'light' | 'dark'

/** Categorical palette, validated on the card colours #edebe8 and #252321. Same values as src/charts/theme.ts. Always show names beside colours. */
const PALETTE: Record<Theme, string[]> = {
  //       blue       orange     aqua       yellow     magenta    green      violet     red
  light: ['#2f74b5', '#d0662e', '#0f938f', '#9b7d00', '#b9648a', '#46932c', '#704eaa', '#c13441'],
  dark: ['#509cd3', '#ca6e2f', '#34b59c', '#b8961b', '#c66499', '#74ae58', '#8878d4', '#e05461'],
}
const SLOTS = 8
const UNKNOWN: Record<Theme, string> = { light: '#7c766d', dark: '#9a948b' }

/** Name and palette slot. 20 agents share 8 colours; the most common ones do not share with each other. */
const AGENTS = new Map<string, [name: string, slot: number]>([
  ['claude', ['Claude Code', 1]], ['codex', ['Codex', 0]], ['copilot', ['GitHub Copilot', 2]], ['antigravity', ['Antigravity', 4]],
  ['gemini', ['Gemini CLI', 3]], ['opencode', ['OpenCode', 5]], ['cline', ['Cline', 6]], ['amp', ['Amp', 7]],
  ['droid', ['Droid', 3]], ['codebuff', ['Codebuff', 5]], ['hermes', ['Hermes', 6]], ['pi', ['Pi', 7]],
  ['goose', ['Goose', 3]], ['kilo', ['Kilo', 5]], ['kimi', ['Kimi', 6]], ['qwen', ['Qwen', 7]],
  ['openclaw', ['OpenClaw', 3]], ['grok', ['Grok Build', 5]], ['zcode', ['ZCode', 6]], ['dsh', ['DeepSeek Harness', 7]],
])
export const AGENT_IDS = [...AGENTS.keys()]

function hash(text: string): number {
  let h = 0
  for (const c of text) h = (h * 31 + c.codePointAt(0)!) >>> 0
  return h
}

export function agentName(id: string): string {
  const known = AGENTS.get(id)
  if (known) return known[0]
  return id.split(/[-_\s]+/).filter(Boolean).map(w => w[0]!.toUpperCase() + w.slice(1)).join(' ') || 'Unknown agent'
}
export function agentColor(id: string, theme: Theme): string {
  const known = AGENTS.get(id)
  return known ? PALETTE[theme][known[1]]! : UNKNOWN[theme]
}
/** Pass every model in the snapshot (unfiltered) as allModels, so filters never repaint models. The first 8 never share a colour. */
export function modelColor(model: string, theme: Theme, allModels: string[] = []): string {
  const models = new Set([...allModels, model])
  const used = new Set<number>()
  for (const m of models) {
    if (used.size === SLOTS) used.clear()
    let slot = hash(m) % SLOTS
    while (used.has(slot)) slot = (slot + 1) % SLOTS
    if (m === model) return PALETTE[theme][slot]!
    used.add(slot)
  }
  return UNKNOWN[theme]
}
