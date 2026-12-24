// Runs `tauri build` without putting this computer's user folder name into the program.
// With the private key in TAURI_SIGNING_PRIVATE_KEY (its text or file path), it also signs the installer
// and writes latest.json, which installed copies read to find updates. Upload both to the GitHub release.
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const signed = Boolean(process.env.TAURI_SIGNING_PRIVATE_KEY)
const { status } = spawnSync(process.execPath, [
  'node_modules/@tauri-apps/cli/tauri.js', 'build',
  ...(signed ? ['--config', JSON.stringify({ bundle: { createUpdaterArtifacts: true } })] : []), ...process.argv.slice(2),
], {
  stdio: 'inherit',
  env: { TAURI_SIGNING_PRIVATE_KEY_PASSWORD: '', ...process.env, CARGO_ENCODED_RUSTFLAGS: `--remap-path-prefix=${homedir()}=~` },
})
if (status === 0 && signed) {
  const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
  const folder = join(process.env.CARGO_TARGET_DIR ?? 'src-tauri/target', 'release/bundle/nsis')
  const installer = `Promptometer_${version}_x64-setup.exe`
  writeFileSync(join(folder, 'latest.json'), JSON.stringify({
    version, pub_date: new Date().toISOString(),
    platforms: { 'windows-x86_64': {
      url: `https://github.com/arifnowfel/promptometer/releases/download/v${version}/${installer}`,
      signature: readFileSync(join(folder, `${installer}.sig`), 'utf8'),
    } },
  }, null, 2))
}
process.exit(status ?? 1)
