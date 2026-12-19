# Community rules

Shared rules lists give ModScope load order, requirement and incompatibility knowledge for mods nobody has written local rules for. This is how LOOT and RimSort stay useful for any mod list: the knowledge is data that can be updated without a new release.

## Layers

The dependency graph (`core/graph.js`) reads three layers, lowest first:

1. **Built-in rules** shipped with ModScope in `core/rules/<Steam app ID>.json`. CK3's sourced Workshop requirements live in `core/rules/1158310.json`.
2. **Community sources** added in **Settings → Community rules**. Each source is converted once and cached in the app's data folder under `community/<app ID>.json` (`core/community.js`).
3. **Local rules** from the Settings text box. A local rule about a pair of mods replaces every built-in or community rule about the same pair, so the user always has the last word.

Community rules match a mod by its ID or Workshop ID (case-insensitive), never by a similar name.

## Formats

| Format                                                                                                | Games                | What is used                                                                           | What is skipped                                                                                          |
| ----------------------------------------------------------------------------------------------------- | -------------------- | -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| ModScope rules: a JSON array of rules, or `{ "format": "modscope-rules", "name": …, "rules": [ … ] }` | Any                  | Every valid rule for the selected game                                                 | Invalid entries and other games' rules                                                                   |
| RimSort `communityRules.json`                                                                         | RimWorld             | `loadAfter`, `loadBefore`, `incompatibleWith`; `loadTop` and `loadBottom` become notes | Entries that are not objects                                                                             |
| LOOT `masterlist.yaml`                                                                                | Skyrim SE, Fallout 4 | `after`, `req`, `inc` between plugin files, and messages                               | Anything with a condition, regular-expression names, and requirements that are files rather than plugins |

The Community rules panel shows how many entries each source skipped.

## Rule fields

The same fields as local rules: `game` (Steam app ID as a string), `mod`, `other`, `type` (`requires`, `after`, `before`, `incompatible`, `optional`, `patch` or `message`), and optional `range`, `gameRange`, `otherRange` (SemVer ranges), `action`, `source` and `date`.

A `message` rule has no `other`. It needs `text`, and can set `severity` to `Informational`, `Low`, `Moderate` or `High`. When the mod is installed and not disabled, the scan shows the text as an **Advice** finding.

## Sharing ModScope's own list

`core/rules/<app ID>.json` files in this repository are plain data. To let installed copies pick up new rules before the next release, add the file's raw GitHub address in Settings → Community rules (for CK3: `https://raw.githubusercontent.com/Ruairi970/ModScope/main/core/rules/1158310.json`).
