import { useEffect, useState } from 'react'
import type { ReportName } from '../../shared/types.ts'
import { useApp } from '../state.tsx'
import { zoneChange } from '../lib/zone.ts'
import { timeLabel } from './ui.tsx'

const AFFECTED: Record<ReportName, string> = {
  usage: 'Daily and session figures',
  claudeSessions: 'Claude session details',
  projects: 'Project figures',
  blocks: 'Block figures',
}
const listing = new Intl.ListFormat('en-US')

/** Everything that makes the figures on screen older or less exact than expected. */
export function Notices() {
  const { snapshot, tz, error, dismissError } = useApp()
  const oldZone = useZoneChange()
  const { reports, pricingFallback, historyError, updatedAt } = snapshot.meta
  const failed = (Object.keys(AFFECTED) as ReportName[]).filter((name) => reports[name].error)
  // One cause often stops every report, so say it once.
  const groups = new Map<string, ReportName[]>()
  for (const name of failed) groups.set(reports[name].error!, [...(groups.get(reports[name].error!) ?? []), name])
  if (!error && !failed.length && !pricingFallback && !historyError && !oldZone.zone) return null
  return (
    <div className="notices" role="alert">
      {error && (
        <p className="notice bad">
          <span><strong>The last update failed.</strong> {error}{updatedAt && ` You are seeing figures from ${timeLabel(updatedAt, tz)}.`}</span>
          <button type="button" className="button small" onClick={dismissError}>Dismiss</button>
        </p>
      )}
      {[...groups].map(([reason, names]) => {
        const last = names.map((name) => reports[name].lastSuccess).filter((t) => t !== null).sort()[0]
        return (
          <p key={reason} className="notice bad">
            <span>
              <strong>{names.length === 4 ? 'Your usage could not be updated.' : `${listing.format(names.map((name) => AFFECTED[name]))} could not be updated.`}</strong> {reason}
              {last && ` You are seeing figures from ${timeLabel(last, tz)}.`}
            </span>
          </p>
        )
      })}
      {pricingFallback && (
        <p className="notice warn"><span><strong>Current prices could not be downloaded.</strong> Costs use the prices built into ccusage, so they may be too low. Promptometer tries again at each update.</span></p>
      )}
      {historyError && <p className="notice warn"><span><strong>Your saved data has a problem.</strong> {historyError}</span></p>}
      {oldZone.zone && (
        <p className="notice info">
          <span><strong>This computer's timezone changed from {oldZone.zone} to {tz}.</strong> Days are saved for each timezone, so older ones may be missing here. They come back if you keep {oldZone.zone}.{oldZone.failed && ' That could not be saved. Try again.'}</span>
          <span className="notice-buttons">
            <button type="button" className="button small" onClick={oldZone.keep}>Keep {oldZone.zone}</button>
            <button type="button" className="button small" onClick={oldZone.accept}>Use {tz}</button>
          </span>
        </p>
      )}
    </div>
  )
}

const ZONE_KEY = 'promptometer-timezone'

/** The computer's old timezone after it changed, until the person chooses one. Settings warns by itself about a change made there. */
function useZoneChange() {
  const { settings: { timezone }, tz, checked, refreshing, saveSettings } = useApp()
  const [zone, setZone] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const settled = checked && !refreshing // otherwise tz may still belong to the settings before
  useEffect(() => {
    if (!settled) return
    const change = zoneChange(localStorage.getItem(ZONE_KEY), timezone, tz)
    if (change.remember) localStorage.setItem(ZONE_KEY, change.remember)
    else localStorage.removeItem(ZONE_KEY)
    setZone(change.zone)
  }, [settled, timezone, tz])
  return {
    zone, failed,
    keep: () => { saveSettings({ timezone: zone }).then(() => { setFailed(false); setZone(null) }, () => setFailed(true)) },
    accept: () => { localStorage.setItem(ZONE_KEY, tz); setZone(null) },
  }
}
