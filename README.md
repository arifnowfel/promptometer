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

### Useful settings

- **Keep running in the tray:** closing the window hides Promptometer next to the clock, where it keeps updating every 5 minutes. When this is off, closing the window quits.
- **Start with Windows:** opens Promptometer when you sign in.
- **Budget alerts:** if you set a monthly budget, Windows notifies you once at 80% and once at 100% each month (again if you change the budget), while Promptometer is running.

### Uninstall

Use Windows Settings, under Apps. Your saved history is kept in the data folder below. To remove it too, tick "Also delete my saved usage history and settings" when you uninstall.

## Good to know

- **Costs are estimates** at pay-as-you-go API prices. If you have a subscription, your bill is different.
- **It stays on your computer.** Your usage is never uploaded. Promptometer goes online only to download current model prices.
- **History is kept.** Agents delete old logs, so Promptometer saves daily totals, session IDs and project names (never conversations). Delete them any time in Settings.
- **"No price"** means the price list does not include that model yet.
- **Projects and Blocks** are available for Claude only.

Data folder: `%APPDATA%\ai-usage-dashboard`

### Check your download

To make sure version 0.1.0 is unchanged, run this in PowerShell in your Downloads folder:

```
Get-FileHash .\Promptometer_0.1.0_x64-setup.exe
```

It should show `B8CA28FA2D98F0B54A87AA72E285D8CF81DA2F7CA3E3933C3608B20BD04A559B`.

## Copyright

Copyright © 2026 Arif Ahmed Nowfel. All rights reserved. You may download and use Promptometer for free. Its source code is not public, and you may not copy, change or redistribute the app without permission.

Promptometer includes [ccusage](https://github.com/ccusage/ccusage) (MIT licence) and other open-source software. Those parts keep their own licences, listed in `LICENSES.txt` in the folder where Promptometer is installed.
