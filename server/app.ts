import { readFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { extname, join, resolve, sep } from 'node:path'
import { createDashboard } from '../core/dashboard.ts'
import { UserError } from '../core/errors.ts'
import type { Settings } from '../shared/types.ts'
import { createNodeHost } from './nodeHost.ts'

const MAX_BODY = 64 * 1024
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.json': 'application/json',
}
const HEADERS = {
  // Charts style their tooltips inline and export PNGs through data: and blob: URLs.
  'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-origin',
}

class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export interface AppOptions {
  /** Folder for settings.json and history.db; created when missing. */
  dataDir: string
  /** Folder with the built page. */
  distDir: string
  /** Limit for one ccusage run; 60 s by default. */
  timeoutMs?: number
}

/** The caller chooses where it listens; it must be 127.0.0.1. Closing the server closes the history file. */
export function createApp({ dataDir, distDir, timeoutMs }: AppOptions): Server {
  const host = createNodeHost({ dataDir })
  const dashboard = createDashboard(host, { timeoutMs })

  async function putSettings(req: IncomingMessage): Promise<Settings> {
    if (req.headers['content-type']?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
      throw new HttpError(415, 'Settings must be sent as JSON.')
    }
    const body = await readBody(req)
    let changes: unknown
    try {
      changes = JSON.parse(body)
    } catch {
      throw new HttpError(400, 'Settings could not be understood. Reload the page and try again.')
    }
    return dashboard.putSettings(changes)
  }

  const api: Record<string, Record<string, (req: IncomingMessage) => Promise<unknown>>> = {
    '/api/snapshot': { GET: () => dashboard.getSnapshot() },
    '/api/refresh': { POST: () => dashboard.refresh() },
    '/api/settings': { GET: () => dashboard.getSettings(), PUT: putSettings },
    '/api/history': { DELETE: () => dashboard.deleteHistory() },
  }

  async function handle(req: IncomingMessage, res: ServerResponse) {
    checkCaller(req)
    const path = req.url!.split('?')[0]!
    if (path.startsWith('/api/')) {
      const methods = Object.hasOwn(api, path) ? api[path]! : null
      if (!methods) throw new HttpError(404, 'This address does not exist.')
      const action = Object.hasOwn(methods, req.method!) ? methods[req.method!]! : null
      if (!action) throw new HttpError(405, 'This action is not supported here.')
      sendJson(res, 200, await action(req))
      return
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'This action is not supported here.')
    const body = await readPageFile(distDir, path)
    res.writeHead(200, {
      ...HEADERS,
      'Content-Type': TYPES[path === '/' ? '.html' : extname(path)] ?? 'application/octet-stream',
      'Cache-Control': 'no-cache',
    }).end(req.method === 'HEAD' ? undefined : body)
  }

  const server = createServer((req, res) => {
    handle(req, res).catch(error => {
      const { status, message } = toHttpError(error)
      sendJson(res, status, { error: message })
    })
  })
  server.on('close', () => { host.close() })
  return server
}

function toHttpError(error: unknown): HttpError {
  if (error instanceof HttpError) return error
  if (error instanceof UserError) return new HttpError(error.kind === 'invalid' ? 400 : 500, error.message)
  console.error(error)
  return new HttpError(500, 'Something went wrong in Promptometer. Restart it and try again.')
}

/** Other websites can send requests to this computer, but not with our Host and Origin. */
function checkCaller(req: IncomingMessage) {
  const port = req.socket.localPort!
  if (!isOwnPage(req.headers.host, req.headers.origin, port)) {
    throw new HttpError(403, `Open Promptometer at http://127.0.0.1:${port} instead.`)
  }
}

export function isOwnPage(host: string | undefined, origin: string | undefined, port: number): boolean {
  const hosts = ['127.0.0.1', 'localhost'].flatMap(name => port === 80 ? [name, `${name}:80`] : [`${name}:${port}`])
  return host !== undefined && hosts.includes(host) && (origin === undefined || origin === `http://${host}`)
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((done, fail) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size <= MAX_BODY) chunks.push(chunk)
    })
    req.on('end', () => { size > MAX_BODY ? fail(new HttpError(413, 'These settings are too large to save.')) : done(Buffer.concat(chunks).toString('utf8')) })
    req.on('error', fail)
  })
}

async function readPageFile(distDir: string, path: string): Promise<Buffer> {
  const root = resolve(distDir)
  try {
    const file = resolve(root, `.${path === '/' ? '/index.html' : decodeURIComponent(path)}`)
    if (file.startsWith(root + sep)) return await readFile(file)
  } catch { /* missing, a folder, or a malformed address */ }
  throw new HttpError(404, path === '/' ? 'The page has not been built yet. Run "npm run build", then reload.' : 'This address does not exist.')
}

function sendJson(res: ServerResponse, status: number, value: unknown) {
  res.writeHead(status, { ...HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(JSON.stringify(value))
}
