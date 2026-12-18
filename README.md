# ModScope 0.3 · Windows x64 preview

An offline desktop scanner and guided crash investigation tool for modded games. This is a preview: see [supported games](SUPPORTED_GAMES.md) and [limits](docs/Limitations.md) before relying on results.

## Install

Use Windows 10 or 11 x64. Check SHA256SUMS.txt with PowerShell Get-FileHash before running. Extract the **entire** portable ZIP into a new local folder and run ModScope.exe. Keep all adjacent files. Alternatively run ModScope-Setup.exe for a per-user installation and Start menu shortcut. Windows may warn about an unknown publisher. Do not disable security protections.

Both builds use the current user's Electron data directory, normally %APPDATA%\\modscope. The portable program requires no installation but still saves settings there. Removing the program leaves personal data, archives and reports intact. The installer registers an uninstaller in Windows Settings. No account, password or API key is needed. Launch via Steam hands a numeric App ID to the installed Steam client and may cause Steam to connect or update.

## Get started

ModScope opens with a short setup screen the first time you run it:

1. **Find your games.** ModScope looks for Steam and every library folder it uses. If Steam isn't found, choose your Steam folder or add a game folder directly.
2. **Pick a game.** Games with full support are listed first. Other Steam games get basic file checks.
3. **Scan.** ModScope indexes the game's mods and checks dependencies. If your mods live outside the game and Workshop folders, add their parent folder first.

After the scan, the dashboard shows what to review. To investigate a crash, select **Investigate a problem** and follow the guided steps ([how the guided investigation works](STAGE_1A.md)). You can rerun setup from **Game Library**. The [full walkthrough](docs/Guide.md) covers every page in detail.

> ModScope only reads files. Test any change in a copy of your launcher playset and saves. [Learn more](docs/Limitations.md)

## Build from source

This project uses Electron 41, JavaScript and Node SQLite. The bundled Chromium renderer supports the same interface on Linux and Windows. Native Node features remove the need to compile SQLite bindings separately. The UI runs sandboxed, jobs run in worker threads and no network service is required for analysis.

Use Node 24 and npm. Run `npm ci`, `npm test`, `npm run accuracy` and `npm start` from the source root. npm run test:ui expects a Linux X display and Playwright's Electron driver. The test uses temporary data, an isolated Steam fixture and a test-only sandbox flag. Do not use test launch flags for normal operation.

For Windows cross-packaging use Linux x64, curl, Info-ZIP zip/unzip and NSIS 3.11. Run npm run build with a fresh dist directory. The script downloads the pinned Windows Electron ZIP and checks its hash. ELECTRON_WIN can point to a predownloaded archive. MAKENSIS can specify a custom executable. Set NSISDIR when using a relocated installation. OUTPUT changes the destination. NO_SETUP=1 skips NSIS. Rebuilding uses pinned inputs but timestamps and NSIS output may vary. Build staging directories remain under the OS temporary directory. Runtime licenses travel with the distribution.

See [troubleshooting](docs/Troubleshooting.md) and [adapter development](docs/Adapters.md).

See the [release changes](CHANGELOG.md), [audit](docs/Audit.md), [diagnostic rules and sources](docs/Diagnostic-rules.md) and [measured accuracy](docs/Accuracy.md).
