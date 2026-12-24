import type { ReportName } from '../../shared/types.ts'
import { useApp } from '../state.tsx'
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
  const { reports, pricingFallback, historyError, updatedAt } = snapshot.meta
  const failed = (Object.keys(AFFECTED) as ReportName[]).filter((name) => reports[name].error)
  // One cause often stops every report, so say it once.
  const groups = new Map<string, ReportName[]>()
  for (const name of failed) groups.set(reports[name].error!, [...(groups.get(reports[name].error!) ?? []), name])
  if (!error && !failed.length && !pricingFallback && !historyError) return null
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
    </div>
  )
}
