import type { Settings, Snapshot } from '../shared/types.ts'
import type { Host } from './host.ts'
import { createRefresher } from './refresh.ts'
import { createSettingsStore } from './settings.ts'

/** Errors meant for the person using the dashboard are UserErrors, from errors.ts. */
export interface Dashboard {
  /** Saved data for the current settings, without running ccusage. */
  getSnapshot(): Promise<Snapshot>
  /**
   * Runs ccusage. Calls made during a run share it, unless the settings have changed since it started.
   * Resolves even when reports fail; see meta.reports.
   */
  refresh(): Promise<Snapshot>
  getSettings(): Promise<Settings>
  /** Takes a Partial<Settings>. Rejects with a UserError when a value is invalid or cannot be saved. */
  putSettings(changes: unknown): Promise<Settings>
  /** Deletes all saved history. Rejects with a UserError when it cannot. */
  deleteHistory(): Promise<Snapshot>
}

export function createDashboard(host: Host, opts: { timeoutMs?: number } = {}): Dashboard {
  const settings = createSettingsStore(host)
  const refresher = createRefresher(host, settings, opts.timeoutMs)
  return {
    getSnapshot: refresher.snapshot,
    refresh: refresher.refresh,
    getSettings: settings.get,
    putSettings: settings.put,
    deleteHistory: refresher.clear,
  }
}
