import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'

/** The files ccusage looks for, first match first (found by experiment with 20.1.2). */
function configFiles(env: NodeJS.ProcessEnv, cwd: string): string[] {
  const home = env.HOME || env.USERPROFILE || homedir()
  const claudeFolders = env.CLAUDE_CONFIG_DIR?.split(',').map(folder => folder.trim()).filter(Boolean)
    .map(folder => folder.replace(/^~(?=$|[\\/])/, () => home))
    .map(folder => basename(folder) === 'projects' ? dirname(folder) : folder)
  const folders = claudeFolders?.length ? claudeFolders
    : [join(env.XDG_CONFIG_HOME || join(home, '.config'), 'claude'), join(home, '.claude')]
  return [join(cwd, '.ccusage'), ...folders].map(folder => join(folder, 'ccusage.json'))
}

/** Contents of the user's own config files, in that order. */
export function readUserConfigs(env = process.env, cwd = process.cwd()): string[] {
  return configFiles(env, cwd).flatMap(file => {
    try {
      return [readFileSync(file, 'utf8')]
    } catch {
      return [] // missing or unreadable: ccusage tries the next one too
    }
  })
}

/** Copies of earlier versions of the user's config. One a day old is not in use by another dashboard's run. */
function removeOldCopies(folder: string, current: string) {
  for (const name of readdirSync(folder)) {
    const file = join(folder, name)
    if (/^ccusage-config-\w+\.json$/.test(name) && name !== current && Date.now() - statSync(file).mtimeMs > 86_400_000) rmSync(file, { force: true })
  }
}

let spareFolder: string | null = null

/** Writes a config of ours for --config and returns its path. */
export function writeConfig(dataDir: string, text: string): string {
  // Named by content, so that dashboards started in different folders do not overwrite each other's.
  const name = `ccusage-config-${createHash('sha256').update(text).digest('hex').slice(0, 12)}.json`
  const write = (folder: string) => {
    const file = join(folder, name)
    try {
      if (readFileSync(file, 'utf8') === text) return file
    } catch { /* not written yet */ }
    writeFileSync(file, text, { mode: 0o600 })
    return file
  }
  try {
    mkdirSync(dataDir, { recursive: true, mode: 0o700 })
    const file = write(dataDir)
    try { removeOldCopies(dataDir, name) } catch { /* try again next time */ }
    return file
  } catch {
    return write(spareFolder ??= mkdtempSync(join(tmpdir(), 'ai-usage-dashboard-')))
  }
}
