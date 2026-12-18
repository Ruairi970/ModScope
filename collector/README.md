# ModScope Collector 1.1

Run the standalone EXE as a normal Windows x64 user. It unpacks the Electron runtime to a temporary folder, starts the collector and waits for it to close. Alternatively extract the entire portable ZIP and start ModScopeCollector.exe inside Collector. Both are unsigned. Do not disable Windows security controls.

Choose your game. Add Steam library accepts the directory containing steamapps. For CK3 a user folder override should contain dlc_load.json. Set the game version separately from its Steam build. Optional JSON import reads selected fields of a matching ModScope JSON report. Refresh and game changes reset custom paths. Review the preview before saving a new ZIP. Upload only the resulting diagnostic ZIP, never your game or save folder.

The collector uses ModScope 0.3's local scan engine with an in-memory database. It reads available activation hints rather than the launcher database or running game. Checks reflect current disk state. There is no historical update feed. Options select export sections. Game summary, coverage, timing and warnings are included. Inventory digests and up to 15 sample paths per mod are optional. Limits include 2500 findings, 100 participant indices, 30 providers per finding, 6 recent diagnostic files, 500 message groups, 15 matches per group, 60 activity entries and 24 MiB of preview JSON. Raw log text is excluded. Optional grouped messages, custom notes, errors, report fields and mod identifiers may contain identifiable text. Activity can cover other games. Redaction is best effort. Review all fields yourself.

Development requires Node 24 and npm ci in the parent project. Run node_modules/.bin/electron collector to start locally. Run node collector/test.js for synthetic collection and unzip comparison. On Linux with a display pass the staged resources/app directory as an additional argument for Playwright. Cross-build with node collector/build.js on Linux using zip, unzip, makensis and ELECTRON_WIN pointing to the official Electron 41.10.7 win32-x64 ZIP. Set OUTPUT to a new destination.

Tested with a generated multi-library CK3 installation and a synthetic log and report. The staged app was run via Linux Electron with file dialogs redirected. Native Windows launch, self-extraction, antivirus behaviour and real game data remain unverified.

## CK3 and Irony

Reads the selected collection in the saved Irony JSON database. Default Windows path is %APPDATA%\Mario\IronyModManager. Highest numeric Database version is preferred. For a portable or older installation use Choose Irony database. Select a saved Database JSON file, not a collection archive. Check the collection name, descriptor count and positions against Irony before sharing the diagnostic ZIP. The Irony option includes the selected collection and its ordered descriptors independently of the inventory checkbox. Disable it to omit the selection. No raw database is exported.

Only full, unique matches use Irony order for analysis. Otherwise launcher detection applies and the report explains the fallback. To compare but analyse launcher hints instead, clear the second Irony checkbox. Saved selection, applied launcher order and runtime activity can differ. No merging or conflict solver support. Do not upload the original Irony database.

Based on public Irony source https://github.com/bcssov/IronyModManager/tree/49f5b6a4f6633582dd042b8bd7da7a12696c0c5c/src including Storage/Store/JsonStore, Storage/Database, Models/ModCollection, Services/ModCollectionService, Shared/Constants and appSettings.win-x64.json. Synthetic database tests and Linux Electron UI export passed. Real Windows and Irony installations remain unverified.
