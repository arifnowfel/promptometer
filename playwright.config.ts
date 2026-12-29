import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { defineConfig } from '@playwright/test'

// Uses installed Chrome, invented data and a temporary data folder. Run `npm run build` first.
const server = (port: number, mode: string, extra: Record<string, string> = {}) => ({
  command: 'node dist-server/main.js --no-open',
  url: `http://127.0.0.1:${port}/`,
  reuseExistingServer: false,
  env: {
    AUD_PORT: String(port), AUD_CCUSAGE_BIN: join(import.meta.dirname, 'test/fake-ccusage.mjs'),
    AUD_DATA_DIR: process.env[`E2E_DIR_${port}`] ??= mkdtempSync(join(tmpdir(), 'aud-e2e-')), FAKE_MODE: mode, ...extra,
  },
})

export default defineConfig({
  testDir: 'e2e',
  workers: 1, // tests share one server and its settings
  timeout: 40_000,
  expect: { timeout: 15_000 },
  use: { baseURL: 'http://127.0.0.1:4450', channel: 'chrome', viewport: { width: 1280, height: 900 } },
  webServer: [server(4450, 'normal'), server(4451, 'empty'), server(4452, 'error'), server(4453, 'single'), server(4454, 'normal', { FAKE_FAIL: 'usage' }), server(4455, 'undated')],
})
