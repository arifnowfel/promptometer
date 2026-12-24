import { mkdirSync, writeFileSync } from 'node:fs'
import { request, type Server } from 'node:http'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '../shared/types.ts'
import { createApp, isOwnPage } from './app.ts'
import { FAKE, tempDir } from './testing.ts'

vi.setConfig({ testTimeout: 30_000 }) // tests start several processes, which is slow on a busy computer
const PORT = 4400
let app: Server
let dir: string
async function start() {
  app = createApp({ dataDir: join(dir, 'data'), distDir: join(dir, 'dist') })
  await new Promise<void>(resolve => { app.listen(PORT, '127.0.0.1', resolve) })
}
beforeEach(async () => {
  dir = tempDir()
  mkdirSync(join(dir, 'dist', 'assets'), { recursive: true })
  writeFileSync(join(dir, 'dist', 'index.html'), '<p>page</p>')
  writeFileSync(join(dir, 'dist', 'assets', 'a.js'), '1')
  writeFileSync(join(dir, 'secret.txt'), 'secret')
  vi.stubEnv('AUD_CCUSAGE_BIN', FAKE)
  await start()
})
afterEach(async () => {
  vi.unstubAllEnvs()
  await new Promise(resolve => { app.close(resolve) })
})

// fetch() would tidy the path and refuse a custom Host
function call(method: string, path: string, options: { headers?: Record<string, string>; body?: string } = {}) {
  return new Promise<{ status: number; headers: Record<string, unknown>; text: string; json: any }>((resolve, reject) => {
    const req = request({ port: PORT, host: '127.0.0.1', method, path, headers: options.headers, agent: false }, res => {
      let text = ''
      res.on('data', d => { text += d })
      res.on('end', () => {
        let json: unknown = null
        try { json = JSON.parse(text) } catch { /* not JSON */ }
        resolve({ status: res.statusCode!, headers: res.headers, text, json })
      })
    })
    req.on('error', reject)
    req.end(options.body)
  })
}
const JSON_TYPE = { 'content-type': 'application/json' }

test('snapshot, refresh and delete', async () => {
  const before = await call('GET', '/api/snapshot')
  expect(before.json).toMatchObject({ daily: [], meta: { updatedAt: null } })
  const refreshed = await call('POST', '/api/refresh')
  expect(refreshed.json.daily.length).toBeGreaterThan(0)
  expect((await call('GET', '/api/snapshot')).json).toEqual(refreshed.json)
  expect((await call('DELETE', '/api/history')).json.daily).toEqual([])
  expect((await call('GET', '/api/snapshot')).json.daily).toEqual([])
})

test('settings are saved, partial and validated', async () => {
  expect((await call('GET', '/api/settings')).json).toEqual(DEFAULT_SETTINGS)
  const put = await call('PUT', '/api/settings', { headers: JSON_TYPE, body: '{"theme":"dark"}' })
  expect(put.json).toEqual({ ...DEFAULT_SETTINGS, theme: 'dark' })
  expect((await call('GET', '/api/settings')).json).toEqual(put.json)
  const bad = await call('PUT', '/api/settings', { headers: JSON_TYPE, body: '{"blockHours":99}' })
  expect([bad.status, typeof bad.json.error]).toEqual([400, 'string'])
  expect((await call('PUT', '/api/settings', { headers: JSON_TYPE, body: '{' })).status).toBe(400)
  expect((await call('PUT', '/api/settings', { headers: { 'content-type': 'text/plain' }, body: '{}' })).status).toBe(415)
  expect((await call('PUT', '/api/settings', { headers: JSON_TYPE, body: ' '.repeat(65 * 1024) })).status).toBe(413)
})

test('rejects other hosts and origins', async () => {
  const status = async (headers: Record<string, string>, path = '/api/snapshot') => (await call('GET', path, { headers })).status
  expect(await status({ host: 'evil.example' })).toBe(403)
  expect(await status({ host: 'evil.example' }, '/')).toBe(403)
  expect(await status({ host: `127.0.0.1:${PORT + 1}` })).toBe(403)
  expect(await status({ origin: 'http://evil.example' })).toBe(403)
  expect(await status({ origin: 'null' })).toBe(403)
  expect(await status({ origin: `http://127.0.0.1:${PORT}` })).toBe(200)
  expect(await status({ host: `localhost:${PORT}`, origin: `http://localhost:${PORT}` })).toBe(200)
})

test('port 80 is left out of Host and Origin by browsers', () => {
  expect(isOwnPage('127.0.0.1', 'http://127.0.0.1', 80)).toBe(true)
  expect(isOwnPage('localhost:80', undefined, 80)).toBe(true)
  expect(isOwnPage('evil.example', undefined, 80)).toBe(false)
  expect(isOwnPage('127.0.0.1', 'http://evil.example', 80)).toBe(false)
  expect(isOwnPage('127.0.0.1', undefined, PORT)).toBe(false)
})

test('serves the page with a same-origin policy', async () => {
  const page = await call('GET', '/')
  expect(page.text).toBe('<p>page</p>')
  expect(page.headers['content-type']).toMatch(/text\/html/)
  expect(page.headers['content-security-policy']).toMatch(/default-src 'self'/)
  expect((await call('GET', '/assets/a.js')).headers['content-type']).toMatch(/javascript/)
})

test.each(['/../secret.txt', '/..%2fsecret.txt', '/..%5csecret.txt', '/%2e%2e/secret.txt', '/assets/../../secret.txt', '/%00', '/%zz', '/nope', '/assets'])(
  'does not serve %s', async path => {
    const res = await call('GET', path)
    expect(res.status).toBe(404)
    expect(res.text).not.toContain('secret')
  })

test('unknown API calls and methods get a plain error', async () => {
  expect((await call('GET', '/api/nope')).status).toBe(404)
  expect((await call('GET', '/api/refresh')).status).toBe(405)
  expect((await call('POST', '/')).status).toBe(405)
})

test('damaged settings and history files are reported, and the app still works', async () => {
  await new Promise(resolve => { app.close(resolve) })
  writeFileSync(join(dir, 'data', 'settings.json'), '{ broken')
  writeFileSync(join(dir, 'data', 'history.db'), 'broken '.repeat(500))
  await start()
  const { json } = await call('GET', '/api/snapshot')
  expect(json.meta.historyError).toMatch(/history could not be read/)
  expect(json.meta.historyError).toMatch(/settings could not be read/)
  expect((await call('POST', '/api/refresh')).json.daily.length).toBeGreaterThan(0)
})

test('two dashboards can share one data folder', async () => {
  const other = createApp({ dataDir: join(dir, 'data'), distDir: join(dir, 'dist') })
  await new Promise<void>(resolve => { other.listen(PORT + 1, '127.0.0.1', resolve) })
  const both = await Promise.all([PORT, PORT + 1].map(async port =>
    (await fetch(`http://127.0.0.1:${port}/api/refresh`, { method: 'POST' })).json() as any))
  for (const s of both) {
    expect(s.meta.historyError).toBe(null)
    expect(s.daily.length).toBeGreaterThan(0)
  }
  await new Promise(resolve => { other.close(resolve) })
})
