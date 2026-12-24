/**
 * What the shared logic in core/ needs from the computer it runs on.
 * server/nodeHost.ts implements it for the web version, src/desktop/host.ts (calling src-tauri) for the desktop app.
 * core/ itself uses no Node, Tauri or DOM API.
 */

export type RunResult =
  | { status: 'done'; code: number; stdout: string; stderr: string }
  /** missing: not found or could not be started. tooLarge: over 256 MB of output. */
  | { status: 'timeout' | 'missing' | 'tooLarge' }

export type Kind = 'daily' | 'sessions' | 'projects' | 'blocks'

export interface StoredRow { key: string; live: boolean; /** JSON text */ data: string }
export interface StoredReport { rows: StoredRow[]; savedAt: string | null }

export interface ReportChange {
  kind: Kind
  context: string
  /** savedAt when the rows were loaded; the save is refused if another copy has saved since */
  basedOn: string | null
  savedAt: string
  put: StoredRow[]
  remove: string[]
}

export interface Host {
  /** Runs the bundled ccusage without a shell, telemetry off, with LOG_LEVEL=5 and NO_COLOR=1. */
  runCcusage(args: string[], timeoutMs: number): Promise<RunResult>
  ccusageVersion(): Promise<string | null>

  /** Contents of the user's own ccusage config files that exist, in the order ccusage looks for them. */
  readUserConfigs(): Promise<string[]>
  /** Writes a config for --config into the data folder (or a spare folder), named by content. Returns its path. */
  writeConfig(text: string): Promise<string>

  /** null when the file does not exist; rejects when it cannot be read */
  readSettings(): Promise<string | null>
  /** Replaces the file in one step. */
  writeSettings(text: string): Promise<void>
  /** Renames an unusable settings file and returns its new name. */
  setSettingsAside(): Promise<string>

  /** A message for the user when saved history could not be used on opening; null when all is well. */
  historyNotice(): Promise<string | null>
  loadHistory(wanted: { kind: Kind; context: string }[]): Promise<StoredReport[]>
  /** One transaction with a lock wait of about 1 s. 'changed' (nothing saved) when any basedOn is out of date. */
  saveHistory(changes: ReportChange[]): Promise<'saved' | 'changed'>
  /** Deletes all rows and damaged copies of the file. */
  clearHistory(): Promise<void>
}
