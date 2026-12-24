import { execFile } from 'node:child_process'
import { createRequire } from 'node:module'
import { promisify } from 'node:util'
import type { RunResult } from '../core/host.ts'

const run = promisify(execFile)
const require = createRequire(import.meta.url)

export function ccusageVersion(): string | null {
  try {
    return require('ccusage/package.json').version
  } catch {
    return null
  }
}

function findProgram(): string {
  const override = process.env.AUD_CCUSAGE_BIN
  if (override) return override
  // The native program is a dependency of the ccusage package, so look it up from there.
  const fromCcusage = createRequire(require.resolve('ccusage/package.json'))
  const file = process.platform === 'win32' ? 'ccusage.exe' : 'ccusage'
  return fromCcusage.resolve(`@ccusage/ccusage-${process.platform}-${process.arch}/bin/${file}`)
}

export async function runCcusage(args: string[], timeoutMs: number): Promise<RunResult> {
  try {
    const program = findProgram()
    const [file, fullArgs] = program.endsWith('.mjs') ? [process.execPath, [program, ...args]] : [program, args]
    const { stdout, stderr } = await run(file, fullArgs, {
      timeout: timeoutMs,
      maxBuffer: 256 * 1024 * 1024,
      windowsHide: true,
      // LOG_LEVEL 5 makes ccusage say on stderr when it could not fetch live prices.
      env: { ...process.env, CCUSAGE_TELEMETRY_DISABLED: '1', DO_NOT_TRACK: '1', NO_COLOR: '1', LOG_LEVEL: '5' },
    })
    return { status: 'done', code: 0, stdout, stderr }
  } catch (caught) {
    const error = caught as { killed?: boolean; code?: unknown; stdout?: string; stderr?: string }
    if (error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return { status: 'tooLarge' }
    if (error.killed) return { status: 'timeout' }
    if (typeof error.code === 'string') return { status: 'missing' }
    return { status: 'done', code: typeof error.code === 'number' ? error.code : -1, stdout: error.stdout ?? '', stderr: error.stderr ?? '' }
  }
}
