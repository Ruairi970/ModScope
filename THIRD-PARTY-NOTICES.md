# Third-party notices

ModScope is released under the MIT licence ([LICENSE](LICENSE)). This page lists outside work it uses or reads, and the terms each comes under.

## Bundled with the app

Runtime packages in `package.json` (`csv-parse`, `diff`, `fast-xml-parser`, `semver`, `yaml`, `yauzl`) and Electron ship with their own licence files inside the release.

## Used only by the tests

- **jomini** (github.com/rakaly/jomini), MIT, by Nick Babcock. `tests/jomini.test.js` checks ModScope's Clausewitz parser against it. The app never loads it.

## Programs ModScope runs but never ships

- **ck3-tiger** (github.com/amtep/tiger), GPL-3.0-or-later. The user chooses their own copy; ModScope runs it as a separate program and reads its `--json` output. No tiger code is included.
- **texconv** (github.com/microsoft/DirectXTex), MIT, downloaded on request by Lean Textures from a pinned, hash-checked release.

## Data the user can choose to download

ModScope suggests these sources in Settings → Community rules and downloads one only when the user asks. They are not included in ModScope.

- **LOOT masterlists** (github.com/loot/skyrimse, github.com/loot/fallout4), CC0-1.0.
- **RimSort Community Rules Database** (github.com/RimSort/Community-Rules-Database). No licence is published for this data, so ModScope does not redistribute it; each user downloads it directly from the RimSort repository.
- **Steam Web API** `ISteamRemoteStorage/GetPublishedFileDetails`, used by the optional Workshop check under Steam's terms.

## Ideas studied, no code copied

Load-order and rules design was compared with LOOT (GPL-3.0), RimSort (GPL-3.0), the XCOM 2 Alternative Mod Launcher (GPL-3.0), Vortex (GPL-3.0), Irony Mod Manager (MIT) and CWTools (MIT). ModScope's code is its own; none of their source is included.
