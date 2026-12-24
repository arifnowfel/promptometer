import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import type { Host } from '../core/host.ts'
import { readUserConfigs, writeConfig } from './config.ts'
import { openHistory } from './history.ts'
import { ccusageVersion, runCcusage } from './runner.ts'

/** dataDir holds settings.json and history.db; it is created when missing. */
export function createNodeHost({ dataDir }: { dataDir: string }): Host & { close(): void } {
  const settingsFile = join(dataDir, 'settings.json')
  const history = openHistory(join(dataDir, 'history.db'))
  return {
    runCcusage,
    ccusageVersion: async () => ccusageVersion(),
    readUserConfigs: async () => readUserConfigs(),
    writeConfig: async text => writeConfig(dataDir, text),
    async readSettings() {
      try {
        return readFileSync(settingsFile, 'utf8')
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
        throw error
      }
    },
    async writeSettings(text) {
      mkdirSync(dataDir, { recursive: true, mode: 0o700 })
      const temporary = `${settingsFile}.${process.pid}.tmp`
      writeFileSync(temporary, text)
      renameSync(temporary, settingsFile)
    },
    async setSettingsAside() {
      const kept = `${settingsFile}.damaged-${Date.now()}`
      renameSync(settingsFile, kept)
      return basename(kept)
    },
    historyNotice: async () => history.notice,
    loadHistory: async wanted => history.load(wanted),
    saveHistory: async changes => history.save(changes),
    clearHistory: async () => { history.clear() },
    close: () => { history.close() },
  }
}
