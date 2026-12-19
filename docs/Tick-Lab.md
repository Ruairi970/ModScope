# Tick Lab (Crusader Kings III)

Compatibility → **Optimise** → **Tick Lab** helps find which mod's script costs the most time per game day when a large modded campaign lags at speeds 4 and 5. It is read-only: ModScope reads mod folders, logs and `pdx_settings.txt`, and never edits a mod, the game, Irony, the Paradox launcher or a save. It never types into the game or runs console commands for you.

A static pattern alone proves no cost. Every finding is _For information_ until a measured profile ranks its script among the 50 most expensive nodes; then it is _Fix first_. No speed-up is claimed without a before/after benchmark.

## 1. Profile a save (by hand)

1. Copy the save you want to test and load the copy. Ironman saves cannot use the console.
2. Launch CK3 with `-debug_mode` (Irony or Steam launch options).
3. Open the console and run `timer_start`, then `performance_test 5 years`, then `timer_dump`.
4. Optional: `print_ai_timings` writes a CSV of AI timings. `Script.Profiling.Gui` shows time per script file and line on screen only; CK3 1.19 has no file output for it.

These command names were read from the strings of ck3.exe 1.19.0.6 (December 2026). `timer_dump` writes `logs/timer_dump_*_tick.txt` in the game's user folder. Reading that file automatically is **not built yet**: its columns are only known from strings in the exe, so the reader will be built against a real captured file.

## 2. Static cost scan

Run **Run Tick Lab scan**. ModScope reads `events/`, `common/on_action/`, `common/scripted_effects/`, `common/scripted_triggers/`, `common/script_values/`, `common/decisions/`, `common/character_interactions/` and `common/game_rules/` of every enabled mod, with the game's own precedence:

- a later mod's file at the same path hides every earlier copy, and files in one folder load in lexical order of their names;
- events: the later definition of an ID wins unless one sets a higher `id_override_priority`;
- `common/` objects: the later definition wins;
- on_actions: every definition counts (they combine).

Only definitions that take effect are counted ("effective"). Files that cannot be parsed are listed under _Not checked or limited_.

| Rule                      | What it finds                                                                                                                                                                                                                                                                                                  | Source                                                           |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Loop over every character | `every_`, `any_`, `random_` or `ordered_` over a global character list: `living_character`, `pool_character` (Moderate), `ruler`, `independent_ruler`, `character_with_royal_court` (Weak). A global loop inside another is Strong: cost grows with the square of the population                               | tiger 1.19.0 `src/ck3/tables/iterators.rs` (lists with no scope) |
| Global loop from a pulse  | A global loop reachable, directly or through up to 4 links (on_action `events`, `random_events`, `first_valid`, `on_actions`, `trigger_event`, scripted effects and triggers), from a per-character pulse. Severity = runs per year × 3 if it runs for every character × nesting² × ½ if a trigger can stop it | tiger 1.19.0 `src/ck3/tables/on_action.rs`                       |
| Shorter list              | `every_living_character` (or `any_`/`random_`/`ordered_`) whose limit is `is_ruler = yes`, `is_independent_ruler = yes` or `has_royal_court = yes`: suggests `every_ruler`, `every_independent_ruler` or `every_character_with_royal_court`. Strong when that is the whole limit                               | ck3-tiger Ideas page; names checked in tiger's iterators table   |
| Whole body is one if      | An `every_` global loop whose only statement is an `if` with a limit: the limit can move into the loop. Not suggested for `random_` and `ordered_`, where it would change which character is picked                                                                                                            | ck3-tiger Ideas page                                             |
| Event triggers itself     | An event whose effects trigger its own ID within 30 days, directly or through a scripted effect it calls (a polling loop). Strong when the event has no trigger to stop it                                                                                                                                     | tiger `src/ck3/data/events.rs`                                   |
| Script errors             | The Optimise "Repeated log errors" groups from `error.log` whose message names a script file, linked to the mod whose copy of that file loads                                                                                                                                                                  | Diagnose → Crashes                                               |

The scan also counts hooks per mod on each pulse (`quarterly_playable_pulse` and the yearly, three-year and five-year pulses) and lists game rules whose names suggest they change population, as found, without guessing what their options do.

## 3. Attribution

`timer_dump` splits time by game system, not by script. Per-mod blame therefore comes from rows that name a script object (for example `print_ai_timings`) mapped onto the scan's index: node, total ms, hits, ms per hit, share, kind, winning mod, file and line, and other mods that define it. on_actions show every definition, since they combine. A name that matches nothing is _Game or unknown_; nothing is guessed. The code is in `core/optimise/ticklab/attribute.js`; it is wired into the scan (`options.profile`) and will be fed once the timer and AI timing files are read.

## 4. Benchmark

Record how long `performance_test 5 years` took (and, if you have them, average and maximum ms per tick from `timer_dump`) under a label such as `baseline` or `autosave yearly`. Use the same save copy for every run. ModScope shows the median days per minute of each label and calls a change faster or slower only when the difference is larger than the run-to-run spread, with at least 3 runs each. Runs are kept in the game's ModScope record next to the Optimise load times.

## 5. Settings (For information)

- **Autosave yearly instead of monthly.** On the test PC rolling autosaves were uncompressed, about 252 MB each (the compressed exit save was 67 MB), so a monthly autosave at speed 5 is a likely stutter source. The first comparison to benchmark.
- **Compressed saves**, **map table off** and **speed 4 in the late game.**
- Setting names are shown only as found in your `pdx_settings.txt`.

## Export

**Export Markdown** and **Export JSON** in Tick Lab and in Optimise include both reports and the benchmark runs.

## Not in this version

- Reading `timer_dump` and `print_ai_timings` files (needs a real captured file).
- Any change to script. Assisted performance rules in Patch Builder come only after a real profile exists, write into the ModScope patch mod, never into a source mod, and only for nodes that are both in the profile's top 50 and have a static finding.
- Removing or culling characters, population caps, or anything that types into the game.
