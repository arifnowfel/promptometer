import { invoke as tauriInvoke } from '@tauri-apps/api/core'
import { UserError } from '../../core/errors.ts'
import type { Host, RunResult } from '../../core/host.ts'

export function hideDetails(e: unknown): never {
  console.error(e)
  throw new UserError('Something went wrong. Restart Promptometer, then try again.')
}

/** Commands reject with a plain message, but callers expect an Error. */
export async function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await tauriInvoke<T>(command, args)
  } catch (e) {
    throw e instanceof Error ? e : new Error(typeof e === 'string' ? e : JSON.stringify(e))
  }
}

/** Each method is one command in src-tauri. */
export const desktopHost: Host = {
  // core/ shows this command's errors as they are, next to the report that failed.
  runCcusage: (args, timeoutMs) => invoke<RunResult>('run_ccusage', { args, timeoutMs }).catch(hideDetails),
  ccusageVersion: () => invoke('ccusage_version'),
  readUserConfigs: () => invoke('read_user_configs'),
  writeConfig: (text) => invoke('write_config', { text }),
  readSettings: () => invoke('read_settings'),
  writeSettings: (text) => invoke('write_settings', { text }),
  setSettingsAside: () => invoke('set_settings_aside'),
  historyNotice: () => invoke('history_notice'),
  loadHistory: (wanted) => invoke('load_history', { wanted }),
  saveHistory: (changes) => invoke('save_history', { changes }),
  clearHistory: () => invoke('clear_history'),
}
