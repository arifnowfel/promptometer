import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll } from 'vitest'

export const FAKE = join(import.meta.dirname, '../test/fake-ccusage.mjs')
const made: string[] = []
export function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'aud-test-'))
  made.push(dir)
  return dir
}
afterAll(() => {
  for (const dir of made) {
    try { rmSync(dir, { recursive: true, force: true, maxRetries: 3 }) } catch { /* still in use */ }
  }
})
