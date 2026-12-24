import type { Format } from './types.ts'

/** Tooltip content as plain data. It is rendered with textContent, so names can never become HTML. */
export interface Tip { title: string; rows: { name?: string; value: string; color?: string }[]; note?: string }

/** A zero may be unpriced usage, so it is never shown as $0. */
export const valueText = (n: number, format: Format) => (n > 0 ? format(n) : 'No value')

export const tipText = (tip: Tip) =>
  [tip.title, ...tip.rows.map((r) => (r.name ? `${r.name} ${r.value}` : r.value)), tip.note].filter(Boolean).join(', ')

export function renderTip(tip: Tip | null): HTMLElement | string {
  if (!tip) return ''
  const add = (parent: HTMLElement, tag: string, cls: string, text = '') => {
    const el = document.createElement(tag)
    el.className = cls
    el.textContent = text
    parent.append(el)
    return el
  }
  const box = document.createElement('div')
  box.className = 'chart-tip'
  add(box, 'div', 'chart-tip-title', tip.title)
  for (const r of tip.rows) {
    const row = add(box, 'div', 'chart-tip-row')
    if (r.color) add(row, 'span', 'chart-tip-key').style.background = r.color
    if (r.name) add(row, 'span', 'chart-tip-name', r.name)
    add(row, 'strong', 'chart-tip-value', r.value)
  }
  if (tip.note) add(box, 'div', 'chart-tip-note', tip.note)
  return box
}
