// Runs `tauri build` without putting this computer's user folder name into the program.
import { spawnSync } from 'node:child_process'
import { homedir } from 'node:os'

const { status } = spawnSync(process.execPath, ['node_modules/@tauri-apps/cli/tauri.js', 'build', ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: { ...process.env, CARGO_ENCODED_RUSTFLAGS: `--remap-path-prefix=${homedir()}=~` },
})
process.exit(status ?? 1)
