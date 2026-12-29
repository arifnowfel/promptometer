<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/images/banner-dark.svg">
  <img src=".github/images/banner-light.svg" alt="Promptometer. See what your AI coding agents use and cost." width="100%">
</picture>

<br>

<a href="https://github.com/arifnowfel/promptometer/releases/latest"><img src=".github/images/download.svg" alt="Download for Windows" height="52"></a>

[![Latest version](https://img.shields.io/github/v/release/arifnowfel/promptometer?label=version&color=2a6a55)](https://github.com/arifnowfel/promptometer/releases/latest)
[![MIT licence](https://img.shields.io/badge/licence-MIT-2a6a55)](LICENSE)

**[Take the tour](#take-the-tour)** · **[Install](#install-on-windows)** · **[Privacy](#your-data-stays-with-you)** · **[Questions](#questions)** · **[For developers](#for-developers)**

</div>

Promptometer counts the tokens your AI coding agents use, and works out what they would cost at API prices. It covers every agent [ccusage](https://ccusage.com) supports, including Claude, Codex, Antigravity, Copilot and Gemini, and shows the ones found on your computer.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/images/tour-dark.gif">
  <img src=".github/images/tour-light.gif" alt="Moving through Promptometer's pages, from the overview to trends, agents, models, sessions, projects and blocks" width="100%">
</picture>

<div align="center"><sub>All pictures on this page use invented data.</sub></div>

## Take the tour

Select a page to open it.

<details open>
<summary><b>Overview</b>: how much have I used, and what would it cost?</summary>
<br>

Your totals, today's use, your monthly budget and where the month is heading.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/images/overview-dark.png">
  <img src=".github/images/overview-light.png" alt="Overview page with total tokens, estimated cost, each agent's share and a budget gauge">
</picture>
</details>

<details>
<summary><b>Trends</b>: is my use going up or down?</summary>
<br>

Daily, weekly or monthly, split by agent or by model. Select a day to see its sessions.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/images/trends-dark.png">
  <img src=".github/images/trends-light.png" alt="Trends page with a chart of estimated cost per day, split by agent">
</picture>
</details>

<details>
<summary><b>Agents</b>: which tool do I use most?</summary>
<br>

Every agent found on your computer, side by side. Open one to see its models and sessions.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/images/agents-dark.png">
  <img src=".github/images/agents-light.png" alt="Agents page with a card for each agent, a daily chart and a ring showing each one's share of cost">
</picture>
</details>

<details>
<summary><b>Models</b>: where do my tokens go?</summary>
<br>

Follow tokens from agent to model to kind, then compare what each model costs per million tokens.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/images/models-dark.png">
  <img src=".github/images/models-light.png" alt="Models page with a flow chart from agents to models to kinds of token">
</picture>
</details>

<details>
<summary><b>Sessions</b>: which conversation was so expensive?</summary>
<br>

Each dot is one conversation. The costly ones stand out, and you can search the full list.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/images/sessions-dark.png">
  <img src=".github/images/sessions-light.png" alt="Sessions page with a dot for each session, placed by tokens and cost">
</picture>
</details>

<details>
<summary><b>Projects</b>: what did each project cost? (Claude only)</summary>
<br>

Bigger boxes cost more. Select one to open it.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/images/projects-dark.png">
  <img src=".github/images/projects-light.png" alt="Projects page with a box for each project, sized by cost">
</picture>
</details>

<details>
<summary><b>Blocks</b>: how much of my Claude block have I used? (Claude only)</summary>
<br>

Claude plans count usage in 5-hour blocks. See the current one, your speed, and where it will end if you keep going.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/images/blocks-dark.png">
  <img src=".github/images/blocks-light.png" alt="Blocks page with a gauge for the current block and a chart of earlier ones">
</picture>
</details>

You can also filter by date and agent, save any chart as a picture or CSV file, choose a light or dark theme, and hide project and session names before you share your screen.

## Install on Windows

1. Download the installer from **[the latest release](https://github.com/arifnowfel/promptometer/releases/latest)**.
2. Open the file. Windows will probably show a warning, explained below.
3. Open Promptometer from the Start menu. It reads the logs already on your computer, which can take up to a minute the first time.

You don't need to install anything else or have an administrator password. If your computer is missing Microsoft's WebView2, which Windows 11 includes, the installer downloads it.

> [!IMPORTANT]
> **Windows may say "Windows protected your PC" and "Unknown publisher".** That is because Promptometer is not signed: a signature that tells Windows who made an app costs money, and this free app doesn't have one. So Windows cannot confirm who made the file or that nobody changed it.
>
> Only continue if you downloaded it from the official page above. If you got the file any other way, delete it. To continue, select **More info**, then **Run anyway**.

<details>
<summary><b>Check that your download is unchanged</b></summary>
<br>

Run this in PowerShell in your Downloads folder, and compare the result with the SHA-256 code on the release page:

```powershell
Get-FileHash .\Promptometer_*_x64-setup.exe
```

</details>

On macOS or Linux, use the [web version](#web-version).

## Your data stays with you

```mermaid
flowchart LR
  subgraph pc["Your computer"]
    logs["Logs your agents keep"] --> app["Promptometer"]
    app --> charts["Charts and tables"]
    app --> history[("Daily totals")]
  end
  prices["Current model prices"] -. download .-> app
  updates["New versions on GitHub"] -. download .-> app
```

**Your usage is never uploaded.** Promptometer goes online only to download current model prices and, in the Windows app, to look for updates on GitHub.

Agents delete old logs, so Promptometer saves daily totals, session IDs and project names, never conversations. You can delete them any time in Settings.

## Questions

<details>
<summary><b>Is this what I will be billed?</b></summary>
<br>

No. Costs are estimates at pay-as-you-go API prices. If you have a subscription, your bill is different.
</details>

<details>
<summary><b>Why does a model say "No price"?</b></summary>
<br>

The price list does not include that model yet.
</details>

<details>
<summary><b>Can it keep running in the background?</b></summary>
<br>

Yes, the Windows app has these settings:

- **Keep running in the tray:** closing the window hides Promptometer next to the clock, where it keeps updating every 5 minutes. When this is off, closing the window quits.
- **Start with Windows:** opens Promptometer when you sign in.
- **Budget alerts:** if you set a monthly budget, Windows notifies you once at 80% and once at 100% each month (again if you change the budget), while Promptometer is running.
</details>

<details>
<summary><b>How do updates work?</b></summary>
<br>

Promptometer looks for a new version when it starts and once a day, and shows a notice when there is one. Nothing is installed until you select **Update now**. Your history and settings are kept.

Version 0.1.0 cannot do this yet, so install the newer version over it once. If the installer asks, choose "Install over it and keep my settings".
</details>

<details>
<summary><b>How do I uninstall it?</b></summary>
<br>

Use Windows Settings, under Apps. Your saved history is kept. To remove it too, tick "Also delete my saved usage history and settings" when you uninstall. The web version uses the same history.
</details>

<details>
<summary><b>Where is my history saved?</b></summary>
<br>

| System | Folder |
|---|---|
| Windows | `%APPDATA%\ai-usage-dashboard` |
| macOS | `~/Library/Application Support/ai-usage-dashboard` |
| Linux | `~/.local/share/ai-usage-dashboard` |

The app and the web version share it.
</details>

Something else? [Ask or report a problem](https://github.com/arifnowfel/promptometer/issues).

## For developers

### Web version

Runs in your browser on Windows, macOS and Linux. You need [Git](https://git-scm.com) and [Node.js](https://nodejs.org) 22.18 or later.

```sh
git clone https://github.com/arifnowfel/promptometer.git
cd promptometer
npm install
npm start
```

Keep the terminal open while you use it, and press Ctrl+C to stop. The page is only reachable from your own device. Set `AUD_PORT` to choose the port, or run `npm start -- --no-open` to skip opening the browser.

<details>
<summary><b>Build the Windows app</b></summary>
<br>

Built with [Tauri](https://v2.tauri.app/start/prerequisites/), which needs Rust and the Microsoft C++ Build Tools. `npm run build:installer` makes the installer in `src-tauri/target/release/bundle/nsis`.

Copies you build yourself still look for updates of the official version; change `plugins.updater` in `src-tauri/tauri.conf.json` if you publish your own.
</details>

<details>
<summary><b>Commands and folders</b></summary>
<br>

| Command | Does |
|---|---|
| `npm test` | Unit tests |
| `npm run typecheck` | Type check |
| `npm run build` then `npm run e2e` | Browser tests, using installed Chrome and invented data |
| `npm run build:app` | Builds the app's page to `dist-app/`; `npm run build:installer` runs this itself |

| Folder | Holds |
|---|---|
| `core/` | Shared logic |
| `server/` | The web server |
| `src-tauri/` | The Windows side of the app |
| `src/` | The page |
</details>

## Licence

Copyright © 2026 Arif Ahmed Nowfel. Promptometer is open source under the [MIT licence](LICENSE).

Promptometer includes [ccusage](https://github.com/ccusage/ccusage) (MIT licence) and other open-source software. Those parts keep their own licences, listed in `LICENSES.txt` in the folder where Promptometer is installed.
