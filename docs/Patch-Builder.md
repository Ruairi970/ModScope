# Patch Builder (experimental)

Compatibility → **Patch Builder** generates a separate _compatibility patch mod_ that combines changes from mods that overwrite each other. It is off until you turn it on, and it is limited to Crusader Kings III, RimWorld and XCOM 2.

## What it never does

- It never edits, moves or deletes a file that belongs to a mod, the game or a launcher. Those are only read.
- It never installs or enables the patch. It writes a new folder (`ModScope-Patch-…`) inside a destination you choose, and refuses a destination inside a mod, a folder that holds mods, the game or the launcher's data folder.
- It never offers a patch that failed a check. A failed build deletes everything it wrote.

## Confidence tiers

| Tier            | Meaning                                                                                              | Default              |
| --------------- | ---------------------------------------------------------------------------------------------------- | -------------------- |
| **Safe**        | Every mod's change is kept: the mods changed different keys, or made the same change                 | Pre-selected         |
| **Assisted**    | A real choice exists (two mods changed one key differently, or one removed it), or a warning applies | Off until you choose |
| **Report only** | Not expressible safely as data, or ModScope could not parse it exactly. Listed with the reason       | Never generated      |
| **Resolved**    | The last-loaded mod already contains every change, so no patch is needed                             | Nothing to do        |

Changes are judged against the game's own copy of a file or definition when one exists (three-way merge). Without one, a key that only one mod has is treated as that mod's addition. A key removed by a mod is always an Assisted choice.

## What it can patch

| Game     | Conflict                                                                                                         | How the patch works                                                                                                                                                                                                                                                                                                                                                                                                               |
| -------- | ---------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CK3      | Several enabled mods ship the same file in `common/`, `events/`, `history/` (`.txt`) or `localization/` (`.yml`) | The patch ships that path with the merged content and loads last. Script files merge by top-level definition, `common/defines` by `NAMESPACE.KEY`, localisation by key. Each definition is copied verbatim from the mod it comes from.                                                                                                                                                                                            |
| RimWorld | Several mods redefine the same Def (`defName`)                                                                   | Conditional XML patch operations, nested inside one `PatchOperationFindMod` per mod, set each changed field on every copy of the Def. They do nothing unless all those mods are active.                                                                                                                                                                                                                                           |
| XCOM 2   | Mods assign different values to one INI setting                                                                  | Always Assisted. You choose the value and the patch writes it. When `XComEngine.ini` lists the mod folders (`ModRootDirs`, set by the XCOM 2 Launcher), ModScope predicts which value the game uses now (marked _game uses this now_) and which folder lets the patch load last. The game does not guarantee that order, so after one launch **Check patches** reads the game's merged INI and reports _Applied_ or _Overridden_. |

Report only, by design: CK3 GUI files (first-loaded precedence), files with repeated top-level keys or unrecognised lines, files hidden by a later `replace_path`; RimWorld Defs with different inheritance attributes or that any mod's XML patch targets by name; XCOM 2 array operations (`+`, `-`, `!`) and class overrides; every other game.

A provider that looks like a compatibility mod (name contains compat, patch or fix) makes the operation Assisted. RimWorld fields that another mod's patch edits by XPath are also Assisted, with a warning.

## Checks before a patch is offered

1. **Round trip.** Every written file is parsed back with ModScope's parsers and must give exactly the planned entries. RimWorld operations are simulated on every copy of the Def.
2. **Coverage.** Recomputed from the source files: every change each mod made is present, except where you chose otherwise.
3. **No-op without its mods** (RimWorld). The operations change nothing when one of their mods is missing.
4. **Source mods untouched.** File listings, sizes and modification times of every input mod, and SHA-256 of every file read, are compared before and after the build.
5. **Removable.** The manifest lists every written file with its SHA-256.
6. **Rescan.** The playset is scanned twice in the same order, without and with the patch last. The patch must add no High or Critical finding and no new missing reference. For CK3 the patch must be the last provider of every file it merges.

Before building, ModScope also checks that the files you reviewed have not changed since the plan.

## Staleness and removal

The patch folder holds `modscope-patch.json`, with the SHA-256 of every input file and every file it wrote. **Check patches** reports:

- **Current**: inputs and patch files match.
- **Stale**: an input mod was updated, removed or disabled, or the game's own file changed. Rebuild before playing.
- **Edited**: a patch file was changed by hand.

**Remove patch** deletes only the files listed in the manifest, and refuses if any was changed or added. Disable the patch in your launcher first.

## Installing

- **CK3**: copy the patch folder and the `.mod` file next to it into `Documents/Paradox Interactive/Crusader Kings III/mod`, add it to a copy of your playset and move it to the end.
- **RimWorld**: copy the folder into `RimWorld/Mods` and enable it after every mod it names.
- **XCOM 2**: copy the folder into the mod folder the plan names (usually the Mods folder), enable it in the XCOM 2 Launcher, start the game once and use **Check patches**.

## Not yet done

- No in-game validation has been recorded yet. Until it is, keep testing on a duplicate playset and copied saves.
- XCOM 2 order hints cover INI merge order only, not Highlander DLC run order; no Assisted review with a three-way diff view, and no Stability Lab trial integration (patch on vs off).
- Sharing a patch with others (zip export) and a **Copy to mod folder** button are open questions.

## XCOM 2 load order

XCOM 2 merges mod `Config` folders one mod root at a time, in the order of `[Engine.DownloadableContentEnumerator] ModRootDirs` in the user's `XComEngine.ini`, and by folder name inside each root (text order, so Workshop folders `100`, `101`, `20` load in that order). The order of `ActiveMods` in `XComModOptions.ini`, which the XCOM 2 Launcher writes from its list, only decides which mods load. Source: robojumper, [Load order](https://robojumper.github.io/too-real/load-order). The reader is `core/managers/xcom2Launcher.js` (`configOrder`). It also reads the launcher's own `settings.json` and exported profiles, read-only.
