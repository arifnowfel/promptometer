# Promptometer

See what your AI coding agents use and cost.

Promptometer counts the tokens your AI coding agents use, and works out what they would cost at API prices. It covers every agent [ccusage](https://ccusage.com) supports, including Claude, Codex, Antigravity, Copilot and Gemini, and shows the ones found on your computer.

## Install on Windows

1. Download the installer from **[the latest release](https://github.com/arifnowfel/promptometer/releases/latest)**.
2. Open the file. Windows will probably show a warning, explained below.
3. Open Promptometer from the Start menu. It reads the logs already on your computer, which can take up to a minute the first time.

You don't need to install anything else or have an administrator password. If your computer is missing Microsoft's WebView2, which Windows 11 includes, the installer downloads it.

### The "Unknown publisher" warning

Windows may say "Windows protected your PC" and "Unknown publisher". That is because Promptometer is not signed: a signature that tells Windows who made an app costs money, and this free app doesn't have one. So Windows cannot confirm who made the file or that nobody changed it.

**Only continue if you downloaded it from the official page above.** If you got the file any other way, delete it. To continue, select **More info**, then **Run anyway**.

### Settings only the app has

- **Keep running in the tray:** closing the window hides Promptometer next to the clock, where it keeps updating every 5 minutes. When this is off, closing the window quits.
- **Start with Windows:** opens Promptometer when you sign in.
- **Budget alerts:** if you set a monthly budget, Windows notifies you once at 80% and once at 100% each month (again if you change the budget), while Promptometer is running.

### Updates

Promptometer looks for a new version when it starts and once a day, and shows a notice when there is one. Nothing is installed until you select **Update now**. Your history and settings are kept. Version 0.1.0 cannot do this yet, so install the newer version over it once.

### Uninstall

Use Windows Settings, under Apps. Your saved history is kept in the data folder below. To remove it too, tick "Also delete my saved usage history and settings" when you uninstall. The web version uses the same history.

## Good to know

- **Costs are estimates** at pay-as-you-go API prices. If you have a subscription, your bill is different.
- **It stays on your computer.** Your usage is never uploaded. Promptometer goes online only to download current model prices and, in the Windows app, to look for updates on GitHub.
- **History is kept.** Agents delete old logs, so Promptometer saves daily totals, session IDs and project names (never conversations). Delete them any time in Settings.
- **"No price"** means the price list does not include that model yet.
- **Projects and Blocks** are available for Claude only.

Data folder: `%APPDATA%\ai-usage-dashboard` on Windows, `~/Library/Application Support/ai-usage-dashboard` on macOS, `~/.local/share/ai-usage-dashboard` on Linux. The app and the web version share it.

### Check your download

To make sure the installer is unchanged, run this in PowerShell in your Downloads folder and compare the result with the SHA-256 code on the release page:

```
Get-FileHash .\Promptometer_*_x64-setup.exe
```

## For developers

### Web version

Runs in your browser on Windows, macOS and Linux. You need [Node.js](https://nodejs.org) 22.18 or later.

```
npm install
npm start
```

Keep the terminal open while you use it, and press Ctrl+C to stop. The page is only reachable from your own device. Set `AUD_PORT` to choose the port, or run `npm start -- --no-open` to skip opening the browser.

### Windows app

Built with [Tauri](https://v2.tauri.app/start/prerequisites/), which needs Rust and the Microsoft C++ Build Tools. `npm run build:installer` makes the installer in `src-tauri/target/release/bundle/nsis`. Copies you build yourself still look for updates of the official version; change `plugins.updater` in `src-tauri/tauri.conf.json` if you publish your own.

### Commands

| Command | Does |
|---|---|
| `npm test` | Unit tests |
| `npm run typecheck` | Type check |
| `npm run build` then `npm run e2e` | Browser tests, using installed Chrome and invented data |
| `npm run build:app` | Builds the app's page to `dist-app/`; `npm run build:installer` runs this itself |

Shared logic is in `core/`, the web server in `server/`, the Windows side in `src-tauri/` and the page in `src/`.

## Licence

Copyright © 2026 Arif Ahmed Nowfel. Promptometer is open source under the [MIT licence](LICENSE).

Promptometer includes [ccusage](https://github.com/ccusage/ccusage) (MIT licence) and other open-source software. Those parts keep their own licences, listed in `LICENSES.txt` in the folder where Promptometer is installed.
