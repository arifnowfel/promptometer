import { spawn } from 'node:child_process'
import { once } from 'node:events'
import type { Server } from 'node:http'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createApp } from './app.ts'

const FIRST_PORT = 4317

function dataFolder(): string {
  if (process.env.AUD_DATA_DIR) return process.env.AUD_DATA_DIR
  const home = homedir()
  const base = process.platform === 'win32' ? process.env.APPDATA ?? join(home, 'AppData', 'Roaming')
    : process.platform === 'darwin' ? join(home, 'Library', 'Application Support')
      : process.env.XDG_DATA_HOME || join(home, '.local', 'share')
  return join(base, 'ai-usage-dashboard')
}

async function listen(app: Server, ports: number[]): Promise<number> {
  for (const port of ports) {
    try {
      app.listen(port, '127.0.0.1')
      await once(app, 'listening')
      return port
    } catch (error) {
      if (!['EADDRINUSE', 'EACCES'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error
    }
  }
  console.error(`No free port (tried ${ports[0]} to ${ports.at(-1)}). Close the other program, or set AUD_PORT to a free port.`)
  process.exit(1)
}

function openBrowser(url: string) {
  const [command, args] = process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url]] as const
    : process.platform === 'darwin' ? ['open', [url]] as const : ['xdg-open', [url]] as const
  spawn(command, args, { detached: true, stdio: 'ignore' }).on('error', () => { /* the URL is printed */ }).unref()
}

const fixedPort = process.env.AUD_PORT
if (fixedPort && !(Number.isInteger(Number(fixedPort)) && Number(fixedPort) > 0 && Number(fixedPort) < 65536)) {
  console.error('AUD_PORT must be a number from 1 to 65535.')
  process.exit(1)
}
// server/ and dist-server/ both sit next to dist/
const app = createApp({ dataDir: dataFolder(), distDir: join(import.meta.dirname, '../dist') })
const port = await listen(app, fixedPort ? [Number(fixedPort)] : Array.from({ length: 20 }, (_, i) => FIRST_PORT + i))
const url = `http://127.0.0.1:${port}`
console.log(`Promptometer is running at ${url}\nPress Ctrl+C to stop it.`)
if (!process.argv.includes('--no-open')) openBrowser(url)
