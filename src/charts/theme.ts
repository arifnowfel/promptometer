import { useMemo, useSyncExternalStore } from 'react'
import { color as zrColor } from 'echarts/core'
import type { ChartTheme } from './types.ts'

const LIGHT = {
  surface: '#edebe8', surface2: '#e1deda', border: '#c6c1b9', text: '#34312d', muted: '#5d5851',
  accent: '#2a6a55', warn: '#7a4f00', bad: '#a0342b',
}
export type Colors = typeof LIGHT & { font: string; theme: ChartTheme }
const DARK: typeof LIGHT = {
  surface: '#252321', surface2: '#34312d', border: '#45413c', text: '#dedad3', muted: '#aca69d',
  accent: '#6db397', warn: '#d9ac60', bad: '#e58f83',
}
const VARS: Record<keyof typeof LIGHT, string> = {
  surface: '--surface', surface2: '--surface-2', border: '--border', text: '--text', muted: '--text-muted',
  accent: '--accent', warn: '--warn', bad: '--bad',
}

export const defaultColors = (theme: ChartTheme): Colors => ({
  ...(theme === 'dark' ? DARK : LIGHT), font: 'system-ui, sans-serif', theme,
})

/** Fallback colours for items that come without one; validated for colour-blind separation in this order. */
export const PALETTE: Record<ChartTheme, string[]> = {
  light: ['#2f74b5', '#d0662e', '#0f938f', '#9b7d00', '#b9648a', '#46932c', '#704eaa', '#c13441'],
  dark: ['#509cd3', '#ca6e2f', '#34b59c', '#b8961b', '#c66499', '#74ae58', '#8878d4', '#e05461'],
}

/** One hue, from few to many. Low values recede towards the surface. */
export const RAMP: Record<ChartTheme, string[]> = {
  light: ['#77b29b', '#569a81', '#3d826a', '#2d6954', '#205140'],
  dark: ['#345c4d', '#417361', '#518b75', '#64a38b', '#7bbaa2'],
}

export const withAlpha = (c: string, alpha: number) => zrColor.modifyAlpha(c, alpha) ?? c

/** White or near-black text, whichever is easier to read on the fill. */
export function inkOn(fill: string): string {
  const rgb = zrColor.parse(fill)
  if (!rgb) return '#ffffff'
  const [r, g, b] = rgb.slice(0, 3).map((v) => {
    const s = v / 255
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.18 ? '#ffffff' : '#0b0b0b'
}

function subscribeTheme(onChange: () => void) {
  // The page may set data-theme after the charts have rendered, so watch the attribute itself.
  const observer = new MutationObserver(onChange)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class', 'style'] })
  return () => observer.disconnect()
}
function themeSnapshot() {
  const css = getComputedStyle(document.documentElement)
  return JSON.stringify([getComputedStyle(document.body).fontFamily, ...Object.values(VARS).map((v) => css.getPropertyValue(v).trim())])
}

export function useColors(theme: ChartTheme): Colors {
  const snapshot = useSyncExternalStore(subscribeTheme, themeSnapshot)
  return useMemo(() => {
    const [font, ...values] = JSON.parse(snapshot) as string[]
    const colors = defaultColors(theme)
    if (font) colors.font = font
    ;(Object.keys(VARS) as (keyof typeof LIGHT)[]).forEach((key, i) => { if (values[i]) colors[key] = values[i] })
    return colors
  }, [snapshot, theme])
}

const REDUCED = '(prefers-reduced-motion: reduce)'
export const useReducedMotion = () =>
  useSyncExternalStore(
    (onChange) => {
      const query = matchMedia(REDUCED)
      query.addEventListener('change', onChange)
      return () => query.removeEventListener('change', onChange)
    },
    () => matchMedia(REDUCED).matches,
  )
