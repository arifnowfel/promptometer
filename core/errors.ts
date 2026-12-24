import type { RunResult } from './host.ts'

/** An error whose message is written for the person using the dashboard. */
export class UserError extends Error {
  /** invalid: what they entered is not allowed; failed: something went wrong on the computer */
  kind: 'invalid' | 'failed'
  constructor(message: string, kind: 'invalid' | 'failed' = 'failed') {
    super(message)
    this.kind = kind
  }
}

/** ccusage could not be found or started, so trying again will not help. */
export class ProgramMissingError extends UserError {}

/** The report from a finished run; throws a UserError that explains any other result. */
export function readReport(result: RunResult): { json: unknown; stderr: string } {
  if (result.status !== 'done') {
    if (result.status === 'tooLarge') throw new UserError('ccusage returned more data than Promptometer can read. Please report this problem.')
    if (result.status === 'timeout') throw new UserError('ccusage took too long to answer and was stopped. Try Refresh again.')
    throw new ProgramMissingError('The ccusage program could not be started. Check that antivirus software has not blocked it, then reinstall Promptometer.')
  }
  if (result.code !== 0) throw new UserError(explainExit(result.stderr))
  try {
    return { json: JSON.parse(result.stdout), stderr: result.stderr }
  } catch {
    throw new UserError('ccusage returned output that Promptometer could not read. Try Refresh again; if it keeps happening, reinstall Promptometer.')
  }
}

function explainExit(stderr: string): string {
  // ccusage names our copy of the config, but the mistake is in the user's own file.
  const mistake = stderr.match(/Invalid ccusage config: .*?\.json: (.*)/)?.[1]?.trim()
  if (mistake) return `Your own ccusage settings file (ccusage.json) has a mistake: ${mistake.slice(0, 200)}. Correct it, then press Refresh.`
  const said = stderr.split('\n').map(line => line.trim()).find(line => line && !line.startsWith('WARN'))
  return `ccusage stopped with an error${said ? ` (${said.slice(0, 200)})` : ''}. Try Refresh again.`
}
