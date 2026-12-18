# Future phase plan · Mod list optimisation and compatibility patches

Status: **proposal, not started** (written December 2026 against ModScope 0.3).

This plan describes a future development phase that adds two connected features:

1. **Optimise**: a report that finds what slows a mod list down or makes it fragile, with suggested changes ranked by benefit and risk.
2. **Patch Builder**: generates a separate _compatibility patch mod_ that makes selected mods work together, instead of leaving the user to hand-edit files.

The overriding requirement is **never break a mod**. Everything below is built around one rule: ModScope never changes, deletes or moves a file that belongs to a mod, the game or a launcher. All output is a new, clearly labelled mod folder that can be switched off or deleted to return exactly to the previous state.

## 1. Why this needs a new phase

Today ModScope only reads. [Limitations](Limitations.md) and [Diagnostic rules](Diagnostic-rules.md) say "automatic fixes are unavailable" and that there is "no automatic deployment, save copying, launcher editing". This phase deliberately changes the first promise (ModScope will now _write a patch mod_) while keeping the rest: no launcher editing, no edits to existing mods, no unattended gameplay. The documentation and the in-app safety text (`safety()` in `ui/app.js`) must be updated in the same release so users are never told something untrue.

## 2. Safety model (applies to every step)

| Rule                             | How it is enforced                                                                                                                                                                                                                        |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Source files are read-only       | The patch writer only accepts a destination it created itself (`mkdtemp`, like `core/backup.js`). A guard refuses any destination inside an indexed mod, game or launcher folder (same check `backup()` uses today)                       |
| Output is one self-contained mod | Every generated file lives in one folder, `ModScope Compatibility Patch (<profile>)`, with its own descriptor/About.xml/XComMod and a `modscope-patch.json` manifest                                                                      |
| Fully reversible                 | Disabling or deleting that folder restores the previous behaviour. The manifest lists every file and its SHA-256 so **Remove patch** deletes only what ModScope wrote and refuses if anything was edited by hand                          |
| Locked to the inputs             | The manifest records the digest of every source mod and file it read (the scan already computes `m.digest`). If any input changes (Workshop update), the patch is marked **stale** and the user is asked to rebuild before playing        |
| Fail closed                      | Each patch operation has a confidence tier (section 5). Anything that is not provably safe is offered as _assisted_ (user chooses) or _report only_. Parse errors, bounded-input limits or unknown syntax drop the operation, never guess |
| Degrade to no-op                 | Where the engine supports it (RimWorld `PatchOperationFindMod`/`MayRequire`, CK3 conditional checks where valid), generated content does nothing if a target mod is missing                                                               |
| Verified before it is offered    | The patch is re-scanned together with the playset; it must introduce **zero** new findings of High or Critical severity and must reduce the conflicts it targets (section 7)                                                              |
| User stays in control            | ModScope never enables the patch in the launcher. It tells the user where to place it and where in the load order, and the Stability Lab trial flow checks it on a duplicate playset first                                                |

## 3. Scope by game

The phase starts with the three games that already have deep adapters (`core/layers.js` `engineFor`). Others stay report-only.

| Game                 | Patch mechanism                                                                                                                 | Phase scope                                                                                                                                                       | Explicitly out of scope                                                                                |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Crusader Kings III   | A last-loaded mod with merged loose files, localisation overrides in a `replace/` folder, single-key `common/defines` overrides | Localisation key union, defines merge, whole-file merges for script files where two mods edit **different** top-level definitions in the same file                | Rewriting script logic, GUI files (first-loaded precedence), anything requiring full Jomini evaluation |
| XCOM 2 / WotC        | A config-only mod with `+`/`-`/`!` INI lines and `CHModDependency` run-order hints                                              | Resolving INI array/scalar conflicts already detected by `core/xcom.js`; adding `RunPriorityGroup`/`RunBefore`/`RunAfter` hints when declared ordering is missing | `ModClassOverrides` conflicts (need compiled code; report only), any `.u`/`.upk` content               |
| RimWorld             | A patch mod of conditional `PatchOperation` XML loaded after its targets                                                        | Def conflicts and `Replace`/`Remove` collisions found by `core/rimworld.js`, wrapped in `PatchOperationFindMod` so they no-op when a target is absent             | Harmony patches, C# assemblies, custom patch classes                                                   |
| Skyrim SE, Fallout 4 | n/a                                                                                                                             | Report only. Point users to established tools (LOOT, xEdit, Synthesis) for record-level patching                                                                  | Any plugin (`.esp`) generation. Getting this wrong corrupts saves; mature tools already exist          |
| Other games          | n/a                                                                                                                             | Optimise report only                                                                                                                                              | Patches                                                                                                |

## 4. Feature A · Optimise report (read-only, ships first)

Optimisation must be measurable or it is a guess. The report separates **measured** facts from **suggestions**, and every suggestion is reversible in the launcher (enable/disable/reorder), never in the files.

Findings, all computed from data the scan already gathers:

- **Fully shadowed mods**: every file a mod provides is overridden by later mods, so it adds load time and nothing else. Suggest disabling, with the list of winners as evidence. Exclude mods that define IDs, dependencies or code, since those can matter without visible files.
- **Duplicate content**: identical bytes provided by several enabled mods (hash match in `providers`). Suggest keeping one provider only where the duplicate is a whole mod (for example a re-upload or a merged pack that already includes another mod).
- **Heavy assets**: largest uncompressed textures and audio per mod, totals per mod, and the share of load size each mod adds. Informational: users decide.
- **Log error spam**: repeated errors per session from `core/diagnostics.js` grouped by attributed mod. Thousands of repeated errors (CK3 `error.log`, RimWorld per-tick exceptions in `Player.log`) cost real time and are the most common actual performance problem in large lists.
- **Load order fixes**: the existing `arrange()` proposal in `core/graph.js`, with the number of declared constraints it would satisfy.
- **Measured load time**: when a session log has start and "loading complete" markers, record the duration per session. The Stability Lab can then compare before/after a change on the same machine. This is the only figure we present as a speed measurement.

UI: a new **Optimise** tab in the Compatibility section, one card per finding with "Why", "Evidence", "Risk" and "How to undo". Export into the existing Reports formats.

## 5. Feature B · Patch Builder

### Confidence tiers

| Tier            | Meaning                                                                                                | Examples                                                                                                                                                                                        | Default                    |
| --------------- | ------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| **Safe**        | Mechanically provable: the output contains every change of every input, and inputs touch disjoint keys | Localisation key union with no shared key; three-way JSON/INI merge where `core/threeway.js` reports only "Left only" / "Right only" / "Same edit"; RimWorld `Add` operations on distinct nodes | Pre-selected               |
| **Assisted**    | A real choice exists. ModScope shows both sides and the base, the user picks                           | "Divergent edits" in a three-way merge; two mods replacing the same CK3 definition; opposing XCOM scalar values                                                                                 | Off until the user chooses |
| **Report only** | Not expressible safely as data                                                                         | Code, binaries, GUI precedence, class overrides, Bethesda records                                                                                                                               | Never generated            |

### Pipeline

1. **Select**: user picks findings on Compatibility, or "Patch everything Safe".
2. **Plan** (worker job `patch-plan`): build a list of operations, each with inputs (mod, file, digest), tier, rationale and the finding it resolves. Pure function, no writes, fully unit-testable.
3. **Review**: the UI shows a diff per operation (three-way for merges), with the base, each mod's version and the result. Assisted items need an explicit choice.
4. **Build** (worker job `patch-build`): write the folder into a new staging directory, emit the game's mod descriptor, `modscope-patch.json` and a human-readable `README.txt` listing what each file does and which mods it needs.
5. **Verify** (worker job `patch-verify`): re-scan with the patch added at the end of the order (section 7). If verification fails, the build is discarded and nothing is offered.
6. **Install guidance**: show where to copy the folder (or a **Copy to mod folder** button that copies only after confirmation and records the destination in the manifest), where to place it in the load order and a reminder to use a duplicate playset.
7. **Lifecycle**: on every later scan, detect the patch by its manifest, mark it stale if inputs changed, offer **Rebuild** or **Remove patch**.

### Proposed code layout

- `core/patch/plan.js`: game-agnostic operation model and tiering.
- `core/patch/ck3.js`, `core/patch/xcom.js`, `core/patch/rimworld.js`: per-game emitters that turn operations into files. Reuse the parsers already in `core/ck3.js`, `core/formats.js` (INI) and `core/rimworld.js`; add writers that round-trip (parse then emit then parse must give the same tree).
- `core/patch/manifest.js`: write, read, stale check and safe removal.
- `core/patch/verify.js`: post-build scan comparison.
- `core/optimise.js`: Feature A findings.
- `worker.js`: new cases `optimise`, `patch-plan`, `patch-build`, `patch-verify`, `patch-remove`.
- `ui/app.js`: Optimise and Patch Builder tabs under Compatibility.

## 6. Making suggestions more accurate

The patch builder is only as good as the conflict data. Before writing patches for a game, tighten its adapter:

- Add per-game _merge semantics tables_ (which CK3 object types merge, replace whole-file or first-wins; which XCOM INI sections allow duplicates) and cite a source for each row in [Diagnostic rules](Diagnostic-rules.md). Rows without a source stay Report only. Several of these behaviours change between game versions, so each row needs a version range.
- Extend the accuracy corpus (`npm run accuracy`, [Accuracy](Accuracy.md)) with patch cases: inputs, expected operations and expected tier. A tier regression fails the build.
- Collect real-world validation from public collections the way [Public validation](Public-validation.md) does, before promoting any rule from Assisted to Safe.

## 7. Verification and testing

Automatic checks before a patch is offered:

1. **Round-trip**: every emitted file parses with ModScope's own parser and matches the planned tree.
2. **Coverage**: for each Safe merge, every key changed by every input mod is present in the output with that mod's value.
3. **Rescan delta**: scan with the patch; targeted conflicts must drop; no new High/Critical findings; no new missing references.
4. **Isolation**: hash every source mod before and after the build; any difference aborts and reports a bug (this should be impossible and is tested as such).
5. **Removal**: build, remove, rescan, and require a result identical to the pre-build scan.

Test suites:

- Unit tests per emitter with synthetic fixtures in `tests/` (same style as the current adapter fixtures).
- Property tests for three-way merge: random disjoint edits must always be Safe and complete; overlapping edits must never be Safe.
- UI test in `tests/ui.js` that walks select, review, build, verify and remove with a fixture library.
- **Manual in-game validation** on Windows for each game before the tier is enabled for real users: load to main menu, start a new game, load an existing save copy, compare error logs with and without the patch. Record results in a new `docs/Patch-validation.md`. Until a game passes, its Patch Builder stays behind an "experimental" setting.

## 8. Milestones

| Milestone                | Delivers                                                                                   | Done when                                                               |
| ------------------------ | ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------- |
| M1 Optimise report       | Feature A, read-only                                                                       | Findings appear for fixture libraries, documented, exported in reports  |
| M2 Patch foundations     | Manifest, staging writer, destination guard, verify and remove; no game emitters yet       | Isolation and removal tests pass; docs and safety text updated          |
| M3 RimWorld Safe patches | Conditional PatchOperation emitter                                                         | All section 7 checks pass; manual validation on one real modded install |
| M4 CK3 Safe patches      | Localisation and defines merges, disjoint-definition file merges                           | As above, including a large list (AGOT collection)                      |
| M5 XCOM 2 Safe patches   | INI conflict resolution, run-order hints                                                   | As above, with Highlander present                                       |
| M6 Assisted merges       | Review UI for divergent edits, per-operation choices saved in the manifest                 | User choices survive a rebuild; stale detection tested                  |
| M7 Lifecycle             | Stale detection on rescan, rebuild flow, Stability Lab trial integration (patch on vs off) | A Workshop update to an input marks the patch stale in the UI           |

M1 is independently useful and has no write risk, so it can ship on its own. M2 must land before any emitter.

## 9. Risks and mitigations

| Risk                                                                                          | Mitigation                                                                                                                                                                                    |
| --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A "Safe" merge is wrong for an engine rule we misunderstood                                   | Every Safe rule needs a cited source and a version range; in-game validation gate per game; experimental flag until validated                                                                 |
| Mods update and the patch silently goes out of date                                           | Digest lock and stale state on every scan; stale patches show a blocking warning on the Dashboard                                                                                             |
| Users expect the patch to fix crashes caused by code                                          | Clear tier labels; Report only items are never presented as fixed; the Limitations page says patches cover data files only                                                                    |
| Patch interferes with a curated pack's own compatibility patch (for example AGOT Submod Core) | Detect known coordination mods and existing `patch`-named mods; never override a file provided by a declared compatibility mod without an Assisted choice                                     |
| Saves become dependent on the patch                                                           | Warn that removing any mod mid-campaign can affect saves; recommend testing on a save copy; for CK3 and RimWorld prefer data-only changes that do not add new save-persisted IDs in Safe tier |
| Scope creep into Bethesda record patching                                                     | Stays out of scope; link existing tools                                                                                                                                                       |

## 10. Open questions for the owner

- Should **Copy to mod folder** exist at all, or should ModScope only ever produce a folder for the user to place? (Copying is convenient but is the first write outside ModScope's own folders.)
- One patch per profile, or one per group of conflicting mods? Per profile is simpler to manage; per group is easier to share.
- Should generated patches be shareable (exported as a zip with the manifest) so others with the same list can use them?
