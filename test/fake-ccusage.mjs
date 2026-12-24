// Stands in for ccusage in tests: same commands and JSON shapes, invented data.
// FAKE_MODE = normal | empty | single | error | garbage | slow | nopricing | liveerror | liveslow (fails or hangs unless --offline)
// FAKE_FAIL = usage | claudeSessions | projects | blocks   makes only that report fail
// FAKE_LOG  = file that gets one line of arguments per run
import { appendFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { fakeReport, reportName } from './fake-reports.mjs'

const args = process.argv.slice(2)
const mode = process.env.FAKE_MODE ?? 'normal'
const report = reportName(args)

if (process.env.FAKE_LOG) appendFileSync(process.env.FAKE_LOG, `${args.join(' ')}\n`)
if (mode === 'slow') await sleep(3000)
if (mode === 'liveslow' && !args.includes('--offline')) await sleep(60_000)
if (mode === 'error' || (mode === 'liveerror' && !args.includes('--offline')) || process.env.FAKE_FAIL === report) {
  console.error('Error: could not read the sample logs')
  process.exit(1)
}
if (mode === 'garbage') {
  console.log('this is not JSON')
  process.exit(0)
}
if (mode === 'nopricing' && args.includes('--no-offline')) {
  console.error('WARN  Failed to fetch LiteLLM pricing (io: connection refused); using embedded pricing.')
  console.error('WARN  Failed to fetch models.dev pricing (io: connection refused); using LiteLLM pricing.')
}
console.log(JSON.stringify(fakeReport(args, mode), null, 2))
