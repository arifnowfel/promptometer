/**
 * seen: the computer's timezone last time. chosen: the one picked in Settings, null for the computer's own.
 * zone is the old timezone when the computer's has changed; remember is what to keep for next time.
 */
export function zoneChange(seen: string | null, chosen: string | null, current: string): { zone: string | null; remember: string | null } {
  if (chosen !== null) return { zone: null, remember: null }
  if (seen === null || seen === current) return { zone: null, remember: current }
  return { zone: seen, remember: seen }
}
