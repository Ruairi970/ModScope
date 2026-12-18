# Unreleased · toward 0.4.0

Fixes
- CK3 data folder: scans now use the real Documents folder reported by the desktop shell (OneDrive redirection included) and probe candidate Paradox folders. Settings shows the folder in use, where it came from and the folders checked, with a "Change data folder" button.
- CK3 local mods whose `.mod` descriptor points outside `mod/` are now indexed automatically and bound to their `dlc_load.json` entry by descriptor filename. Paths that resolve to a drive or filesystem root are rejected. The "External mod path" warning now appears only when the target is missing.
- Export: overwriting an existing file confirmed in the save dialog now works. The file extension is corrected automatically (and a second prompt appears if that would replace another file). Files are written to a temporary name and renamed. The success notice shows the path and a "Reveal in folder" button.
- Errors no longer fade after six seconds. They stay until dismissed, with expandable details and a "Copy details" button.

Faster scans
- Scans are about 2 to 2.6 times faster on a 4-core PC for script-heavy mod lists (150 CK3-style mods: 5.3 s to 2.5 s; 400 mods: 19.7 s to 7.5 s). Files are read, hashed and parsed on worker threads and folded back in file order, so results are identical. The script parser and hashing are also faster on one thread. See [Performance](docs/Performance.md).
- The scan footer shows a progress bar, "N of M files" and an estimated time left, which learns this PC's speed from the previous scan. Backups, recoveries and log reading show time left too.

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
