# Public sample validation

Research and replay date 2026-12-18 UTC, using the build workspace clock. The public checks are separate from the synthetic accuracy benchmark. They exercise static analysis and diagnostic classification. No games were launched, no mod code ran and no subscriptions, saves, installed games or launcher configurations were touched.

From the source tree after installing dependencies, run `node tests/public.js --fetch`. This opt-in command requires curl, HTTPS access to public GitHub and Steam pages, and a writable temporary directory. It never sends local logs, game paths or credentials. It reads fixed URLs, verifies all eleven source files against Git blob identities, creates an isolated fixture, uses in-memory SQLite and removes the temporary data. Public pages and issue bodies can change, so a drift or download failure requires reviewing the source before changing any expectation. Do not assume a failed download is a passing test.

The same script supports a previously collected private cache using `MODSCOPE_SAMPLES=/path/to/cache node tests/public.js` on Linux. The cache root must contain the following inputs, which the distribution excludes.

- `ck3research/public/` with the seven matching repository-relative paths listed in the script.
- `xcomresearch/` with Highlander's XComGame.ini and XComEngine.ini, LWOTC's copies prefixed with lw, and the raw collection HTML saved as marcollection.
- `logresearch/hugs` and `logresearch/xcom`, each a GitHub API JSON array containing the corresponding issue object and its body.

## Results

All five checks passed using both cached material and a fresh fetch. Each row represents one check. These are deliberately small observations with specific expected outcomes. They do not measure gameplay stability.

| Source and origin | Independent expectation | Actual result and limits |
| --- | --- | --- |
| [AGOT Submod Core source tree](https://api.github.com/repos/JediNick/AGOT_Submod_Core/git/trees/7b491e6a6f7911e445a4001390952d6dfa0939b1?recursive=1), [Workshop declaration](https://steamcommunity.com/sharedfiles/filedetails/?id=3034473189). Real descriptor, one scripted effect file, one gene file and four trigger files in a reconstructed single-mod CK3 playset | Read the descriptor values and identify a named trigger. Detect the missing AGOT Workshop requirement from the separate public declaration. | Version 1.5.4, supported 1.19.*, ID 3034473189, is_agot_plus_loaded_trigger identified and required item 2962333032 reported absent. The selected game version 1.19.0 was a fixture input. Twelve weak unresolved references cannot be judged without the remaining content. They are excluded from claims about defects in the actual mod. |
| [Community Highlander](https://api.github.com/repos/X2CommunityCore/X2WOTCCommunityHighlander/git/trees/27d47761d2f76bdb29fba6326516741ab8e741d3?recursive=1) and [Long War of the Chosen](https://api.github.com/repos/long-war-2/lwotc/git/trees/297349746623a4d8284b133831de654949a8f316?recursive=1). The two public Config/XComGame.ini and two Config/XComEngine.ini files, with reconstructed XComMod IDs based on source directories | Count literal active class and dependency declarations. Check the explicit minimum version, recognize one installed dependency and avoid inferring class conflicts from common filenames. | All 15 class additions, five requirements, four absent providers and 19 incompatibility declarations recognized. No competing class reported. Minimum Highlander version 1.32.0 detected. Installed version unknown. These files do not establish runtime package availability. |
| [HugsLib issue 114](https://github.com/UnlimitedHugs/RimworldHugsLib/issues/114), both public code blocks from the report | A 401 while uploading a log and a related exception concern publication, with attached stacks. | Two low-severity publication groups, each retaining 12 frames at the configured cap. No installed mod list was supplied, so provider attribution was not tested here. |
| [Community Highlander issue 1561](https://github.com/X2CommunityCore/X2WOTCCommunityHighlander/issues/1561), both public movement trace blocks | The submitted waypoint calculations show a reported behavioral problem without an explicit fault message. | Zero diagnostic groups. The parser did not mistake movement traces for crash evidence. It cannot infer the movement bug from those numbers. |
| [Marbozir's Amalgamation Modlist](https://steamcommunity.com/sharedfiles/filedetails/?id=3348448747). Real membership IDs in a reconstructed empty Workshop directory tree | Read each item ID without assuming subscription, activation, presence of playable content or a valid load order. | All 481 distinct items found as empty directories with unknown activation and subscription. No collection payloads were obtained. This checks identity handling only. |

## Interpretation

Marbozir's collection description explicitly cautions that some old requirements can be satisfied by functionality moved into other mods. The page also specifies AML and particular DLC. Neither ownership nor the presence of replacement features can be established by a list of IDs. The replay uses no collection-specific suppressions. A missing declaration remains a prompt to verify alternatives. It does not warrant automatically installing another mod.

For the XCOM checks, the public [Highlander dependency implementation](https://api.github.com/repos/X2CommunityCore/X2WOTCCommunityHighlander/git/blobs/2433748d41df36e940966b74f6adda667df735e5) gives distinct meanings to required mods, incompatible mods, ignored declarations and minimum versions. A declaration's presence establishes metadata only. It does not prove the conflict occurs in every game or release.
