# Unreleased

Shared knowledge, outside tools and more games

- **Community rules** (Settings). Add a shared rules list and ModScope uses it for any mod in your list: a ModScope rules file, RimSort's community rules for RimWorld, or LOOT's masterlist for Skyrim SE and Fallout 4. Your local rules still win for the same pair of mods. Lists can carry notes about a mod, shown as Advice findings. CK3's sourced rules moved from code to `core/rules/1158310.json`. [How it works](docs/Community-rules.md)
- **Check with ck3-tiger** (Compatibility → Findings, CK3). Runs your own ck3-tiger on the whole mod list and lists which mods have the most serious reports.
- **Check Workshop online** (Mods → Installed). After asking, looks up each Workshop mod on Steam and lists ones that were removed, banned, have an update Steam has not downloaded, or changed in the last 7 days.
- Parser fix: tagged blocks such as `color = hsv { … }` are read as one value, as the game reads them. Found by a new test that checks ModScope's parser against jomini.
- **Each game is now a data file** in `core/games/`. Folders, activation file, mod description format, version file and logs are read from it, so a game that uses formats ModScope already knows needs no code. [Field reference](docs/Adapters.md)
- **New: Stellaris, Hearts of Iron IV, Europa Universalis IV, Imperator: Rome** through the shared Paradox launcher formats (descriptor.mod, dlc_load.json, launcher playsets), and **Victoria 3 and Europa Universalis V** through `.metadata/metadata.json` and `content_load.json`. Their mods get requirements, load order, version checks, load-order file priority and a comparison of every top-level object in `common/` and `events/` across mods.
- `supported_version` values written as `v3.*` are now checked like `3.*`.
- ModScope now has an MIT licence, and THIRD-PARTY-NOTICES.md lists the outside tools and data it uses.

# ModScope 0.5.0

Launch speed: what the game waits on while it loads, for any game and mod list

- **Compatibility → Launch speed** measures a launch (Windows) and labels every 10 seconds by what limited it: the game's own processing, the disk, antivirus scanning, or waiting. It samples the game, antivirus processes and the drives the game reads from every 2 seconds using WMI classes that are the same in every Windows language. For Crusader Kings III the run is also split into the game's loading phases from debug.log (mods and file listing, checksum, script database, texture lookup, interface assets) with the main menu time from the log. [How it works](docs/Launch-Speed.md)
- Launches compare by label: a change is faster only when its median time to the menu beats the baseline by more than the run-to-run spread, and the verdict says which limit changed.
- **Check this PC**: Defender and other antivirus, drive type for the game, mod and data folders, commit limit against the last launch's commit peak, page file drive, power plan and battery, OneDrive, save folder size, Memory integrity and Game Mode. Two fixes run from a button with an undo: a Defender process exclusion for the game's program (through Windows' administrator prompt) and leaving the Power saver plan. Nothing removes any mod or content.
- Lean textures measurements now record the same activity data (one shared measurement module, core/launch).

# ModScope 0.4.0

Patch Builder for Crusader Kings III: object level, field level, checked against the game's rules

- Rules researched for CK3 1.19 from the ck3-tiger validator (v1.19.0, the release for CK3 1.19) and the CK3 modding wiki, with links in [CK3 modding rules](docs/CK3-Modding-Rules.md). CK3 has no `INJECT:`/`REPLACE:` partial overrides (those are Victoria 3 and EU5), so patches never use them.
- **Who wins each object.** For every trait, building, event, decision, scripted trigger or effect, define and localisation key that several mods define in different files, the plan shows the definition the game actually uses: by file name order across the game and every mod, with each folder's rule (last wins, first wins for localisation and GUI, combined for on_actions, appended for title and province history, duplicate characters in 1.19).
- **Object patches.** Where the type is last-wins, the patch ships one definition in a file named to load after every other file in that folder (`zzzz_modscope_patch.txt`, or a `~` prefix when a mod already sorts later). Safe when the mods changed different fields of a common original (the game's definition, or a parent mod such as AGOT that every copy requires); Assisted when changes overlap and you pick the copy. Defines are patched one `NAMESPACE.KEY` at a time. Events carry their `namespace`, `@variables` travel with their definition, and events that use a file-local scripted trigger are left alone.
- **Field-level merges.** Two mods that change different fields of the same definition (in the same file or in different files) now merge inside it, recursively, instead of becoming a pick-one choice. Event options match by `name`. Lists, `if`/`else` chains and repeated keys stay whole. Removed fields and effects that two mods both add to are kept but make the operation Assisted. Text is spliced verbatim and parsed back against the plan.
- **Localisation a submod loses.** A submod or compatch that redefines its parent's key outside a `replace` folder loses (first wins). The patch can ship the submod's text in `localization/replace/<language>/` (Assisted).
- **Stricter checks before a patch is offered:** UTF-8 with BOM on every file (title and province history without a BOM are now read as Windows-1252, as the game does), balanced braces, safe file names, localisation names and headers, `supported_version` matching the game, no references that the source files did not already have, the patch's object files loading last, and the rescan confirming the patch's copy wins each object.
- **Optional ck3-tiger run.** Point ModScope at your own ck3-tiger executable and each build is validated in your playset's context; structural problems in the patch fail the build.
- **Review:** each operation shows what each mod changed, what the patch keeps, why its tier, and a diff from what the game uses now.
- The scan now also compares definitions in 17 more CK3 database folders (character interactions, casus belli, schemes, men-at-arms, governments, perks, opinion modifiers, important actions, council tasks, court positions, nicknames, holdings, factions, dynasty legacies, story cycles, vassal contracts, game rules), so their cross-file conflicts are reported and can be patched.
- Fixes: sibling submods ("AGOT Submod A", "AGOT Submod B") no longer count as compatches for each other because they share their parent's name; `color = rgb { … }` values no longer stop a file from merging.

Tick Lab (Crusader Kings III)

- **Optimise → Tick Lab** looks for script that costs time every game day at speeds 4 and 5: loops over every character (and loops inside loops), loops reached from per-character pulses, loops that could use a shorter list, events that re-trigger themselves within 30 days, and script errors in error.log. Only definitions that take effect after load order count. Read-only; findings stay For information until a measured profile ranks them. [How it works](docs/Tick-Lab.md)
- Step-by-step profiling guide for the CK3 console, a benchmark log that compares settings by median days per minute against the run-to-run spread, and settings cards (autosave interval, compressed saves, map table, speed 4). Exported with the Optimise report.

Lean textures (experimental, Crusader Kings III)

- New **Compatibility → Lean textures** tab, off until turned on. It plans, from DDS headers only, how much texture memory a collection's winning textures use and what smaller copies would save at a 4096, 2048 or 1024 px cap, by mod, area and texture, with Markdown and JSON export. [How it works](docs/Lean-Textures.md)
- On request it builds a separate **ModScope Lean Textures** mod into a folder you choose: top mip levels removed byte for byte, each file verified, with a manifest for staleness checks, incremental rebuilds and removal of only what it wrote. Map, interface, coat of arms, FX and data textures are never touched, and the mod is never enabled for you.
- Opt-in on Windows: uncompressed textures are compressed (BC1 or BC3, only in formats the game itself ships for that role) and textures without mips get a full chain plus the cap, using Microsoft's texconv from a pinned, hash-checked download or your own copy.
- **Measure a launch** samples ck3.exe's commit, working set, disk reads and CPU every 2 seconds until it idles at the main menu, and keeps runs side by side. A settings trial changes texture quality and streaming in `pdx_settings.txt` with a backup and Restore.

Mod list backups and quick testing

- New **Mods → Backups & testing** tab. Backs up the game's own mod list file and restores it exactly, with what each backup changes compared with now. A backup is made before every change, including before a restore.
- Quick test for CK3, XCOM 2 and RimWorld: a halving search turns off half of the remaining suspects each round and writes the list, so finding the mod behind an error takes a few launches instead of toggling mods by hand. Mods that need a turned-off mod go off with it; "Always keep on" holds frameworks. "Restore my list" undoes the whole test, and a banner shows while a test list is applied.
- Stability Lab: "Apply this list for me" writes a trial's list to the game and verifies it in one step.
- Start without launcher for CK3 and XCOM 2, so the launcher doesn't replace the test list.

Fixes from testing a real 128-mod CK3 collection

- CK3 Workshop mods whose folder has no `descriptor.mod` now take their name, version and requirements from `mod/ugc_<id>.mod`, as the game does. They were listed by Workshop number, and mods requiring them got false "Missing or external requirement" findings rated High.
- CK3 game version is read from `launcher/launcher-settings.json`, so findings no longer say "Version: Unknown".
- A requirement that names a loaded mod with an extra tag, such as "A Game of Thrones (AGOT)" for "A Game of Thrones", is matched and shown as an informational "Requirement matched by similar name" instead of a High missing requirement.
- Patch Builder (CK3): the game reads only the last copy of a file, so an entry an earlier mod has and a later mod drops is now treated as a removal you decide on. Safe merges no longer bring back what a compatch removed on purpose. Files inside `.git` and other dot folders are no longer listed.
- Save check and list import accept `mod/ugc_<id>.mod`, the form saves, `dlc_load.json` and Irony use. Every mod in a CK3 save was shown as missing.
- Irony: the collections and the selected one are read from Irony's own database (`Database_*.json`), read only.
- Stability Lab: size-limit notes from a large mod list no longer stop a trial from being verified automatically. Only problems reading the active list do.
- Crash diagnosis flags a log or crash report written by a different game version from the one installed. CK3 "Invalid supported_version in file: mod/ugc_<id>.mod" messages now name the mod, and say when it is disabled and the message is harmless.
- Optimise shows "Reading mod N of M" while it reads mods, and the load-time note no longer mentions RimWorld on other games.
- Snapshot compare says "No changes since this snapshot" instead of showing `[]`.

Fixes

- CK3 data folder: scans now use the real Documents folder reported by the desktop shell (OneDrive redirection included) and probe candidate Paradox folders. Settings shows the folder in use, where it came from and the folders checked, with a "Change data folder" button.
- CK3 local mods whose `.mod` descriptor points outside `mod/` are now indexed automatically and bound to their `dlc_load.json` entry by descriptor filename. Paths that resolve to a drive or filesystem root are rejected. The "External mod path" warning now appears only when the target is missing.
- Export: overwriting an existing file confirmed in the save dialog now works. The file extension is corrected automatically (and a second prompt appears if that would replace another file). Files are written to a temporary name and renamed. The success notice shows the path and a "Reveal in folder" button.
- Errors no longer fade after six seconds. They stay until dismissed, with expandable details and a "Copy details" button.

Faster scans

- Scans are about 2 to 2.6 times faster on a 4-core PC for script-heavy mod lists (150 CK3-style mods: 5.3 s to 2.5 s; 400 mods: 19.7 s to 7.5 s). Files are read, hashed and parsed on worker threads and folded back in file order, so results are identical. The script parser and hashing are also faster on one thread. See [Performance](docs/Performance.md).
- The scan footer shows a progress bar, "N of M files" and an estimated time left, which learns this PC's speed from the previous scan. Backups, recoveries and log reading show time left too.

Suggested fixes

- Each grouped log message now gets a specific suggested fix when the scan indexed the identifier, file or plugin it names (`core/advice.js`). It names the mods and positions involved and says which change to try first: enable the disabled mod that defines a missing trigger, Def or culture; reinstall or install a missing master; move a master above the plugin that needs it; name the mod whose `replace_path` removed a base definition; keep one of two loaded mods that define the same ID or add a merge patch; update the mod a Harmony patch failure or version message names. When the definition is loaded, the fix points at the file and line to check instead. Lines with no exact evidence keep the general category advice.
- Each fix states its basis and a confidence level, and the Logs page shows it as "Suggested fix" above the general guidance.
- "What went wrong?" now picks the most serious finding that matches the symptom (not the first one found) and prefers a log fix that names the mod.

Patch Builder (experimental, off by default)

- Compatibility → Patch Builder plans and builds a separate compatibility patch mod for CK3 (same-path script, defines and localisation files), RimWorld (Defs redefined by several mods) and XCOM 2 (one INI setting with competing values). Operations are Safe (pre-selected), Assisted (you choose) or Report only, with the reason.
- ModScope never edits mods, game or launcher files: the patch goes into a new folder you choose, with a `modscope-patch.json` manifest of SHA-256 hashes. Builds are verified (round trip, coverage, source mods untouched, rescan with the patch last) and deleted if any check fails. Check patches marks a patch stale when an input changes; Remove patch deletes only what ModScope wrote. See [Patch Builder](docs/Patch-Builder.md).

Releases and updates

- Every push to `main` builds ModScope-Setup.exe, the portable ZIP and SHA256SUMS.txt on GitHub Actions and publishes them as a GitHub release (version = package.json major.minor + build number).
- The installed app checks for a newer release at start-up and can download, verify, silently install and reopen itself. The portable copy links to the release page.

Added (not yet connected to Load Order or Stability Lab)

- `core/managers/`: a read-only ManagerAdapter interface with a Paradox Launcher adapter (reads a copy of `launcher-v2.sqlite` with its WAL files, discovers the schema dynamically, falls back to `dlc_load.json` with a stated reason) and an Irony adapter (reads Irony's native collection ZIP and launcher-style collection JSON; detects Irony patch mods). Formats come from reading Irony's source and are not yet compared with files from a real machine.
- Settings, CK3: "Export environment report". Records which launcher and manager files exist, sizes, database table and column names and value shapes. It contains no mod or playset names, and home, Documents and data-folder paths are replaced with placeholders.

Tests: `tests/phase1.test.js`, `tests/desktop.test.js` (real `desktop.js` against a mocked Electron), `tests/managers.test.js`, and `tests/ui-errors.js` (real `ui/` in plain Chromium with a stubbed bridge).

# ModScope 0.3.0 · Stage 1A preview

Adds a persistent guided investigation with symptom-specific evidence, root groups, counterevidence, rescan tracking and history. Stability Lab supports differential checklists, read-only configuration verification, correction, dependency-aware interaction testing and confirmation. See [the guide](docs/Stage-1A.md) and [benchmark](docs/Stage-bench.md).

# ModScope 0.2.0 · Windows x64 preview

- Separates incomplete Workshop downloads, detected folders and activation evidence. Adds a preview for plain text mod lists and selected AML exports.
- Uses stable package identities and checks dependency chains, version constraints, pins and ordering recommendations. Shows supported loose-file winner changes before a proposed reorder.
- Adds scoped CK3 references, selected AGOT requirements with sources, XCOM class and INI operations, RimWorld version folders and XML patch distinctions. Extends metadata and malformed input checks for the other adapters.
- Explains severity, confidence, consequences and coverage. Groups log evidence by occurrence and role, keeps stack context and flags stale log attribution.
- Adds symptom-guided investigation, essential mods for isolation, returning issues since a working profile, plaintext CK3 save checks and finding annotations tied to current evidence.
- Reuses hashing buffers and limits high-frequency ownership terms. The largest measured first scan improved. Peak memory increased and repeat scans varied.
- Adds benchmark fixtures, public example replay, diagnostic sources, Linux desktop regression coverage and repeatable packaging checks.

Review [installation and usage](README.md), [audit](docs/Audit.md) and [measured accuracy](docs/Accuracy.md) before changing a playset.
