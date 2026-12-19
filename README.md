# ModScope 0.3 · Windows x64 preview

An offline desktop scanner and guided crash investigation tool for modded games. This is a preview: see [supported games](SUPPORTED_GAMES.md) and [limits](docs/Limitations.md) before relying on results.

## Install

Use Windows 10 or 11 x64. Download the newest build from [Releases](https://github.com/Ruairi970/ModScope/releases/latest). Check SHA256SUMS.txt with PowerShell Get-FileHash before running. Extract the **entire** portable ZIP into a new local folder and run ModScope.exe. Keep all adjacent files. Alternatively run ModScope-Setup.exe for a per-user installation and Start menu shortcut. Windows may warn about an unknown publisher. Do not disable security protections.

Both builds use the current user's Electron data directory, normally %APPDATA%\\modscope. The portable program requires no installation but still saves settings there. Removing the program leaves personal data, archives and reports intact. The installer registers an uninstaller in Windows Settings. No account, password or API key is needed. When the installed copy starts, it asks GitHub whether a newer release exists. If so it offers **Update now**, which downloads ModScope-Setup.exe, checks it against the release's SHA256SUMS.txt, installs it silently and reopens ModScope. The portable copy offers the release page instead. This check sends nothing about your games or mods; set `MODSCOPE_NO_UPDATE=1` to turn it off. Launch via Steam hands a numeric App ID to the installed Steam client and may cause Steam to connect or update.

## Get started

ModScope opens with a short setup screen the first time you run it:

1. **Find your games.** ModScope looks for Steam and every library folder it uses. If Steam isn't found, choose your Steam folder or add a game folder directly.
2. **Pick a game.** Games with full support are listed first. Other Steam games get basic file checks.
3. **Scan.** ModScope indexes the game's mods and checks dependencies. If your mods live outside the game and Workshop folders, add their parent folder first.

After the scan, the dashboard shows what to review. To investigate a crash, select **Investigate a problem** and follow the guided steps ([how the guided investigation works](STAGE_1A.md)). You can rerun setup from **Settings → Game Library**. The [full walkthrough](docs/Guide.md) covers every page in detail.

> ModScope reads files. The exceptions all wait for your click: **Mods → Backups & testing** changes the game's mod list file when you press Apply or Restore, after backing it up; the experimental **Patch Builder** and **Lean textures** write new mods only into a folder you choose, outside your mods, game and launcher folders; the Lean textures settings trial changes three texture values in CK3's `pdx_settings.txt` after backing it up; and **Launch speed** fix buttons add a Defender process exclusion for the game or switch off the Power saver plan, each with an undo. Test any change in a copy of your saves. [Learn more](docs/Limitations.md)

To find out why a game is slow to reach its main menu on your PC, see [Launch speed](docs/Launch-Speed.md): it measures what limits each part of loading (the game itself, the disk or antivirus scanning) and checks Windows settings that slow any mod list, with a one-click fix and undo where Windows allows it.

For a large Crusader Kings III collection that runs out of memory while loading, see [Lean textures](docs/Lean-Textures.md): a generated override mod with smaller copies of the heaviest textures, plus a launch measurement to check the result.

## Build from source

This project uses Electron 41, JavaScript and Node SQLite. The bundled Chromium renderer supports the same interface on Linux and Windows. Native Node features remove the need to compile SQLite bindings separately. The UI runs sandboxed, jobs run in worker threads and no network service is required for analysis.

Use Node 24 and npm. Run `npm ci`, `npm test`, `npm run accuracy` and `npm start` from the source root. npm run test:ui expects a Linux X display and Playwright's Electron driver. The test uses temporary data, an isolated Steam fixture and a test-only sandbox flag. Do not use test launch flags for normal operation.

### Build in Visual Studio (Windows x64)

You need Visual Studio 2022 or 2026 with the **Desktop development with C++** workload, [Node.js 24](https://nodejs.org) and, for the installers, [NSIS 3](https://nsis.sourceforge.io). Git for Windows is not required.

1. Open `ModScope.sln`.
2. Pick **Release** and **x64** in the toolbar.
3. Choose **Build > Build Solution** (Ctrl+Shift+B).

The first build runs `npm ci` and downloads the pinned Electron runtime into `obj\`, checking its SHA256. Everything you need afterwards is in `Release\`:

| Path                                                               | What it is                                       |
| ------------------------------------------------------------------ | ------------------------------------------------ |
| `Release\ModScope\ModScope.exe`                                    | The app. Run it straight from this folder        |
| `Release\Collector\ModScopeCollector.exe`                          | ModScope Collector                               |
| `Release\Packages\ModScope-win-x64.zip`                            | Portable ZIP of the app                          |
| `Release\Packages\ModScope-Setup.exe`                              | Per-user installer (only when NSIS is installed) |
| `Release\Packages\Collector-portable.zip`, `ModScopeCollector.exe` | Collector ZIP and single-file launcher           |
| `Release\Packages\SHA256SUMS.txt`                                  | Hashes of every package                          |

Press F5 in Release to start the built app. In **Debug**, Build only installs packages and F5 runs ModScope from source with Electron. Right-click a project to build only ModScope or only the Collector. **Clean** removes that project's results. Close ModScope before rebuilding.

From a command prompt, `msbuild ModScope.sln /p:Configuration=Release /p:Platform=x64` does the same.

### Build from the command line

`npm run build` builds the app on Windows or Linux and `node collector/build.js` builds the Collector, both into `Release\`. Linux needs curl, Info-ZIP zip/unzip and NSIS 3.11. ELECTRON_WIN can point to a predownloaded archive. MAKENSIS can specify a custom executable. Set NSISDIR when using a relocated installation. OUTPUT changes the destination. NO_SETUP=1 skips NSIS. Without NSIS the installers are skipped with a warning. Rebuilding uses pinned inputs but timestamps and NSIS output may vary. Runtime licenses travel with the distribution.

See [troubleshooting](docs/Troubleshooting.md) and [adapter development](docs/Adapters.md).

See the [release changes](CHANGELOG.md), [community rules](docs/Community-rules.md), [audit](docs/Audit.md), [diagnostic rules and sources](docs/Diagnostic-rules.md) and [measured accuracy](docs/Accuracy.md).
