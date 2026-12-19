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

Changes are judged against a common original (three-way merge): the game's own copy of a file or definition, or, when the game has none, the copy of a parent mod that every other copy's mod requires (for example AGOT, under two AGOT submods). Without one, a key that only one mod has is treated as that mod's addition. A key removed by a mod is always an Assisted choice.

When two mods change the same definition differently, ModScope merges inside it, field by field and recursively, if they changed different fields. A block merges field by field only when it is a plain set of named fields; event options match by their `name`. Lists such as `{ a b c }`, `if`/`else` chains and other repeated keys are compared whole. A removed field, or effects that two mods both add to one effect block (their order could matter), keep the result but make the operation Assisted. The merged text is the last mod's copy with the other mods' statements spliced in verbatim, and it must parse back to exactly the planned tokens.

## What it can patch

| Game     | Conflict                                                                                                         | How the patch works                                                                                                                                                                                                                                                                                                                                                                                                               |
| -------- | ---------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CK3      | Several enabled mods ship the same file in `common/`, `events/`, `history/` (`.txt`) or `localization/` (`.yml`) | The patch ships that path with the merged content and loads last. Script files merge by top-level definition, then field by field inside a definition two mods changed; `common/defines` by `NAMESPACE.KEY`, localisation by key. Text is copied verbatim from the mods.                                                                                                                                                          |
| CK3      | Several enabled mods define the same object in files with **different names**                                    | The game uses one definition, chosen by file name order (see _Who wins each object_). For last-wins types the patch ships one definition, merged or chosen, in `<folder>/zzzz_modscope_patch.txt`, named to load after every other file there. Defines one `NAMESPACE.KEY` at a time. Localisation keys a submod loses (first wins) go to `localization/replace/<lang>/`.                                                         |
| RimWorld | Several mods redefine the same Def (`defName`)                                                                   | Conditional XML patch operations, nested inside one `PatchOperationFindMod` per mod, set each changed field on every copy of the Def. They do nothing unless all those mods are active.                                                                                                                                                                                                                                           |
| XCOM 2   | Mods assign different values to one INI setting                                                                  | Always Assisted. You choose the value and the patch writes it. When `XComEngine.ini` lists the mod folders (`ModRootDirs`, set by the XCOM 2 Launcher), ModScope predicts which value the game uses now (marked _game uses this now_) and which folder lets the patch load last. The game does not guarantee that order, so after one launch **Check patches** reads the game's merged INI and reports _Applied_ or _Overridden_. |

Report only, by design: CK3 GUI files (first-loaded precedence), files with repeated top-level keys or unrecognised lines, files hidden by a later `replace_path`; RimWorld Defs with different inheritance attributes or that any mod's XML patch targets by name; XCOM 2 array operations (`+`, `-`, `!`) and class overrides; every other game.

A provider that looks like a compatibility mod (name contains compat, patch or fix) makes the operation Assisted, unless its role is known (see below). RimWorld fields that another mod's patch edits by XPath are also Assisted, with a warning.

## Who wins each object (CK3)

The plan lists every object, define and localisation key that several enabled mods define in different files, with the definition the game actually uses. The order is by relative path across the game and every mod, not playset order: `common/traits/vs_traits.txt` beats `common/traits/bk_traits.txt` even when Better Knights loads later. Each folder's rule decides (see [CK3 modding rules](CK3-Modding-Rules.md)).

An object patch is offered when the type is last-wins and a definition can stand alone:

| Situation                                                                                                     | Tier        |
| ------------------------------------------------------------------------------------------------------------- | ----------- |
| The mods changed different fields of the common original                                                      | Safe        |
| Only one mod changed it, but a later file shadows that change with an unchanged copy                          | Safe        |
| The mods' changes overlap, or there is no common original: you pick the copy the patch ships                  | Assisted    |
| A removed field or combined effects                                                                           | Assisted    |
| The definition the game uses already has every change, or a compatch that loads last supersedes               | Resolved    |
| on_actions, characters (1.19), title and province history, landed titles, genes, GUI                          | Report only |
| The definition uses `@variables` defined elsewhere or with different values, or a file-local scripted trigger | Report only |

`@variables` a definition uses travel with it; events carry `namespace = …`. A same-path merge in the same plan takes precedence for its files' objects; plan again after building it.

**Localisation a submod loses.** Outside a `replace` folder the first definition wins, so a submod or compatch that redefines its parent's key loses. When the later mod requires (Strong) or names (Moderate) the winner, one Assisted operation per language ships the later mod's text in `localization/replace/<lang>/zzzz_modscope_patch_l_<lang>.yml`.

## CK3 rules the merge follows

The engine's rules, as modelled by the [ck3-tiger](https://github.com/amtep/tiger) validator (which records in-game tests in its source) and Paradox forum guidance. They live in `core/patch/ck3rules.js` with their sources.

| What                               | Rule                                                                                                                                                         |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Same relative path                 | The last-loaded mod's file replaces every earlier copy, including the game's. Only that copy is read.                                                        |
| Different files in one folder      | Files load in lexical order of their names across the game and every mod.                                                                                    |
| `common/` objects                  | Last wins: a later definition with the same name replaces the earlier one, and the game logs a duplicate.                                                    |
| Events                             | Last wins. From CK3 1.20, a higher `id_override_priority` wins.                                                                                              |
| Characters                         | In 1.19 a second definition creates a duplicate character (an error). From CK3 1.20, a higher `history_override_priority` wins.                              |
| Title and province history         | Every block for one title or province is added together.                                                                                                     |
| Encoding                           | UTF-8 with BOM; history without a BOM is read as Windows-1252. The patch always writes UTF-8 with BOM.                                                       |
| `INJECT:` / `REPLACE:` prefixes    | Not supported by CK3 (Victoria 3 and EU5 only). Never written.                                                                                               |
| Localisation                       | First wins, except in a folder named `replace` (anywhere in the path), where the later one wins.                                                             |
| GUI types and templates            | First wins.                                                                                                                                                  |
| `common/on_action`                 | Every definition of a name is kept. All their `events` and `on_actions` lists fire; only the first `trigger` and `effect` count.                             |
| `replace_path` in `descriptor.mod` | Hides that one folder of the game and of earlier mods, not the folders below it. ModScope used to treat sub-folders as replaced; fixed here and in the scan. |

### Compatibility patches decide their files

A compatch or submod that loads after a mod and ships the same file has already decided how that file should look. Its copy _supersedes_ the earlier copy, which is left out of the merge, so its removals and emptied files stand. A copy is superseded when the later mod:

- lists the earlier mod as a requirement in its metadata (**Strong**), or
- has compat, compatch, patch, fix, submod or integration in its name and names the earlier mod, in words or by its initials, such as _LoV + AGOT Compatch_ for _Legacy of Valyria_ and _A Game of Thrones_ (**Moderate**).

If only the compatch's copy is left, the file is **Resolved**: the game already uses it. Otherwise the other copies merge as usual, and a removal by the compatch is still an Assisted choice against any mod it does not supersede. Coverage checks skip superseded copies and say so. This fixes the live-test case where a Safe merge restored 10 triggers that a compatch had emptied on purpose.

### on_action hooks

Two mods that add hooks to the same vanilla on_action in the same file lose one mod's hooks, because only the last copy loads. When every copy only appended plain names to `events` or `on_actions`, and every other field (trigger, effect, weights, delayed events) matches the game's copy, the patch writes one block with the game's entries followed by each mod's additions, in load order. That is what the game runs when mods use separate files. A changed trigger or effect, a removed entry, a repeated entry or a delay keeps it an Assisted choice. Coverage checks that every mod's hooks are present.

## Load time

What the research found about CK3 load times:

- Database loading is the largest part of startup, and opening many small files is slow on Windows ([Paradox, Anatomy of a game startup](https://forum.paradoxplaza.com/forum/threads/anatomy-of-a-game-startup-and-loading.1482960/post-27681323)).
- Players report large gains from antivirus exclusions for the game folder, keeping the save folder small, and removing unused mods ([forum](https://forum.paradoxplaza.com/forum/threads/initializing-the-game-takes-forever.1422237), [forum](https://admin-forum.paradoxplaza.com/forum/threads/ck3-takes-to-long-to-load.1626050)). These are reports, not measurements.
- error.log spam from missing objects can grow to hundreds of thousands of lines, but editing a mod's on_actions to silence it crashed the game in one reported case ([Steam discussion](https://steamcommunity.com/workshop/filedetails/discussion/2975514448/501685556736996871)). ModScope never edits scripts to silence errors; the Optimise tab reports the spam and its owner.

What the Patch Builder does about it:

- **Load-neutral check.** Every build checks that the patch only writes paths its mods already ship, so the game reads the same number of files, and reports the bytes replaced and written.
- **Hide exact duplicates** (optional, Assisted, never pre-selected). When every definition in the copy of a `common/` file the game reads now is also defined, identically, in another file that keeps loading, the patch can ship an empty file at that path. The game then skips parsing those duplicates and their `database_conflicts.log` entries, and nothing it uses changes. Never offered for on_actions, defines, scripted GUIs, script values or files using `@` variables, for a path the patch also merges, or when the surviving copy is itself merged or hidden. After the build, **Still defined** re-reads the surviving files and fails if any definition is no longer identical. The gain is small and only measurable in game, and objects may list in a different order in menus.
- **Save folder note.** When `save games` holds more than 50 saves, the plan suggests moving old ones out (reversible, outside the patch).

Heavier assets, duplicate files across mods, fully overridden mods and error.log spam are reported by the Optimise tab, not patched: a patch mod can only add files, so it cannot make another mod's assets smaller or stop them loading.

## Checks before a patch is offered

1. **Round trip.** Every written file is parsed back with ModScope's parsers and must give exactly the planned entries. RimWorld operations are simulated on every copy of the Def.
2. **Coverage.** Recomputed from the source files: every change each mod made is present, except where you chose otherwise.
3. **No-op without its mods** (RimWorld). The operations change nothing when one of their mods is missing.
4. **Source mods untouched.** File listings, sizes and modification times of every input mod, and SHA-256 of every file read, are compared before and after the build.
5. **Removable.** The manifest lists every written file with its SHA-256.
6. **Load-neutral** (CK3). The patch only writes paths its mods already ship, plus one small object file per folder that has object patches. **Still defined** for hidden duplicates. **Loads last**: no file from the game or an enabled mod sorts after an object file.
7. **Output checks** (CK3): UTF-8 with one BOM on every file, balanced braces and quotes, lowercase ASCII paths short enough for Windows, localisation names, headers and language folders, `descriptor.mod` fields with `supported_version` matching the scanned game version, and **No new references**: every trigger, effect, event, trait or other name the patch uses already appears in the files it was built from.
8. **Rescan.** The playset is scanned twice in the same order, without and with the patch last. The patch must add no High or Critical finding and no new missing reference (by name). For CK3 the patch must be the last provider of every file it merges, and its copy of each patched object must load last.
9. **ck3-tiger** (optional, CK3). If you choose your own ck3-tiger executable, it checks the patch with every enabled mod loaded first. Parse, brace, encoding and file-name errors and fatal reports in the patch's files fail the build; other reports are listed as advice, since copied text carries its mod's own warnings. ModScope never downloads ck3-tiger.

Before building, ModScope also checks that the files you reviewed have not changed since the plan.

## Staleness and removal

The patch folder holds `modscope-patch.json`, with the SHA-256 of every input file and every file it wrote. **Check patches** reports:

- **Current**: inputs and patch files match.
- **Stale**: an input mod was updated, removed or disabled, or the game's own file changed. Rebuild before playing.
- **Edited**: a patch file was changed by hand.

**Remove patch** deletes only the files listed in the manifest, and refuses if any was changed or added. Disable the patch in your launcher first. It never deletes a copy inside a Steam library. A build that is cancelled or stopped leaves its `ModScope-Patch-*` folder marked, and the next build in that destination removes it. If the rescan is skipped (some enabled mods have no known position), the patch is kept and shown as "Not checked", not as passed.

## Installing

- **CK3**: copy the patch folder and the `.mod` file next to it into `Documents/Paradox Interactive/Crusader Kings III/mod`, add it to a copy of your playset and move it to the end.
- **RimWorld**: copy the folder into `RimWorld/Mods` and enable it after every mod it names.
- **XCOM 2**: copy the folder into the mod folder the plan names (usually the Mods folder), enable it in the XCOM 2 Launcher, start the game once and use **Check patches**.

## Not yet done

- No in-game validation has been recorded yet. Still to check in game: that a superseded-copy merge plays as the compatch intended, that combined on_action hooks fire once each, and whether hiding duplicates shortens startup measurably.
- Object patches, field-level merges and localisation replace files are checked against ck3-tiger's model of the loader, not yet in game. See the live test list for the next batch.
- GUI files stay Report only (first wins, and widgets nest by name).
- XCOM 2 order hints cover INI merge order only, not Highlander DLC run order; no Stability Lab trial integration (patch on vs off).
- Sharing a patch with others (zip export) and a **Copy to mod folder** button are open questions.

## XCOM 2 load order

XCOM 2 merges mod `Config` folders one mod root at a time, in the order of `[Engine.DownloadableContentEnumerator] ModRootDirs` in the user's `XComEngine.ini`, and by folder name inside each root (text order, so Workshop folders `100`, `101`, `20` load in that order). The order of `ActiveMods` in `XComModOptions.ini`, which the XCOM 2 Launcher writes from its list, only decides which mods load. Source: robojumper, [Load order](https://robojumper.github.io/too-real/load-order). The reader is `core/managers/xcom2Launcher.js` (`configOrder`). It also reads the launcher's own `settings.json` and exported profiles, read-only.
