// Writes src-tauri/licences/ccusage.txt: the licences of the Rust packages compiled into ccusage.exe.
// Run it after changing the ccusage version (the build checks this), with the ccusage source of that version:
//   git clone --depth 1 --branch v<version> https://github.com/ccusage/ccusage.git <folder>
//   node scripts/ccusage-licences.mjs <folder>
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const target = 'x86_64-pc-windows-msvc'
const { version } = JSON.parse(readFileSync(join(process.argv[2], 'apps/ccusage/package.json'), 'utf8'))
const cargo = (...args) => execFileSync('cargo', args, { cwd: join(process.argv[2], 'rust'), maxBuffer: 1e9, encoding: 'utf8' })
cargo('fetch', '--locked', '--target', target)
const { packages, resolve } = JSON.parse(cargo('metadata', '--format-version=1', '--locked', '--offline', '--filter-platform', target))
const byId = new Map(packages.map(p => [p.id, p]))
const nodes = new Map(resolve.nodes.map(n => [n.id, n]))

/** Same choices as src-tauri/licences.rs */
function licenceTexts({ manifest_path, license }) {
  const folder = dirname(manifest_path)
  let files = readdirSync(folder).filter(f => /^(LICEN[SC]E|COPYING|NOTICE|UNLICENSE)/i.test(f) && statSync(join(folder, f)).isFile()).sort()
  const mit = files.find(f => /MIT/i.test(f))
  if (mit && !license?.includes(' AND ')) files = [mit]
  return files.map(f => readFileSync(join(folder, f), 'utf8').replaceAll('\r\n', '\n').trim())
}

const texts = new Map()
const seen = new Set()
function visit(id) {
  const p = byId.get(id)
  if (seen.has(id) || p.targets.some(t => t.kind.includes('proc-macro'))) return
  seen.add(id)
  if (p.source !== null) {
    const title = `${p.name} ${p.version} (${p.license}) ${p.repository ?? ''}`
    const found = licenceTexts(p)
    if (found.length === 0) {
      console.warn('No licence text:', title)
      found.push('The source code of the packages above is at the addresses given.')
    }
    for (const text of found) texts.set(text, [...texts.get(text) ?? [], title])
  }
  for (const dep of nodes.get(id).deps) if (dep.dep_kinds.some(k => k.kind === null)) visit(dep.pkg)
}
visit(packages.find(p => p.name === 'ccusage' && p.source === null).id)

writeFileSync('src-tauri/licences/ccusage.txt', `ccusage.exe ${version} includes the software below.\n`
  + [...texts].map(([text, titles]) => `\n${'='.repeat(80)}\n${titles.sort().join('\n')}\n\n${text}\n`).join(''))
