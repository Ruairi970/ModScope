# ModScope 0.2 · Game coverage

Use this page to choose an activation source and decide which findings need manual confirmation. [Diagnostic rules and sources](Diagnostic-rules.md) describes the evidence for each check. Findings refer to a local scan. No game, save or mod code is run during analysis. None of these adapters has been certified against a live installation.

## Before interpreting results

* Select the installation by Steam App ID. **Add mod folder** expects the parent of individual mod directories. For a skipped link or junction, add the real parent explicitly. Check for incomplete Workshop downloads and unavailable drives.
* In **Settings**, point **User data folder** at the game's own folder under Documents or its equivalent. Use **Activation file** to override a default below. If a launcher maintains several profiles, confirm the profile in that launcher. A selected file can reflect an earlier run.
* **Mods → Load Order** can import or manually record the active set. A saved checklist takes precedence over automatic activation until reset. This is a user assertion. Verify it whenever the launcher changes. An installed item, an active list entry and a mod that actually initialized in game are three different observations.
* Automatic log locations below are candidates. Import a file or folder in **Diagnose → Crashes** for redirected folders, mod managers, crash reporters and games with no known default. Use UTF-8 text. A log association identifies a place to investigate. Preserve a working playset and test on copies.

## Inventory and activation

| Game | Inventory beyond Steam Workshop | Activation source or fallback | Useful diagnostic input |
| --- | --- | --- | --- |
| Crusader Kings III · 1158310 | Paradox Interactive/Crusader Kings III/mod, adjacent .mod paths under the indexed parent, descriptor.mod and remote IDs | enabled_mods in dlc_load.json, mapped to local descriptor names or ugc_ID.mod. Confirm the selected launcher playset manually | logs/error.log, game.log, debug.log, database_conflicts.log, crashes and exception.txt under the user folder |
| XCOM 2 · 268500 | XComGame/Mods or XCom2-WarOfTheChosen/XComGame/Mods. WotC is detected when its game folder exists, or when only its user folder exists; the Settings box overrides | ActiveMods in XComGame/Config/XComModOptions.ini or recognized tab-separated AML export selected as activation file. A disabled .XComMod-disabled is recorded | My Games/XCOM2 or My Games/XCOM2 War of the Chosen, then XComGame/Logs/Launch.log |
| RimWorld · 294100 | Mods, installed Data packages with About/About.xml, Workshop package IDs | Config/ModsConfig.xml activeMods, including selected Workshop aliases. A duplicated ID can leave activation ambiguous | Player.log in LocalLow/Ludeon Studios/RimWorld by Ludeon Studios or the Linux Unity data folder |
| Skyrim Special Edition · 489830 | Data plugins with .esm, .esp and .esl extensions | LocalAppData/Skyrim Special Edition/plugins.txt, starred entries plus recognized implicit plugins present on disk. Confirm uncertain entries manually | Import text crash reports, manager logs or available Papyrus logs |
| Fallout 4 · 377160 | Data plugins as above | LocalAppData/Fallout4/plugins.txt and known implicit plugins. If recognized sTestFile entries are configured, check actual activation manually | Import text crash reports or manager logs |
| Project Zomboid · 108600 | Installation mods, Zomboid/mods, Workshop item/mods children, root and selected version-specific mod.info | Select a server INI with a semicolon-separated Mods line or use a checklist. A client save can use a different list | Zomboid/console.txt and imported server logs |
| Mount & Blade II Bannerlord · 261550 | Modules/SubModule.xml | SingleplayerData entries in Configs/LauncherData.xml under Mount and Blade II Bannerlord. Multiplayer and third-party launcher profiles require confirmation | Import launcher, engine or crash report text |
| Call to Arms – Gates of Hell · 400750 | mods and brace-form mod.info | Choose the user profile containing options.set, or the file itself. Verify recognized mod_ID entries | Import the active profile's game or crash logs |
| Other games | Immediate children under mods or added parents | Manual checklist only | Imported logs and folders |

## Interpretation boundaries

| Adapter | What the engine can check | What remains uncertain |
| --- | --- | --- |
| CK3 | Named dependencies, four-component version declarations and wildcards, loose files, selected script databases and references, localisation, suppression of vanilla directories, selected sourced Workshop requirements. Higher event or character priority is version-gated at 1.20. Plaintext save headers can expose mod labels | Complete Jomini evaluation, GUI types, generated scopes, cross-language localisation coverage, arbitrary launcher databases, encrypted or binary saves. AGOT support is item-specific and cannot identify every release combination |
| XCOM 2 and WotC | DLCName, declared expansion requirement, selected Highlander dependency fields, exact INI additions and removals, competing ModClassOverrides, selected scalar and array conflicts | DLC ownership, package contents, compiled classes, hook order, runtime templates, complete config replay. A base game mod in a WotC collection alone establishes no failure |
| RimWorld | Package requirements, incompatibleWith, load hints and forced directions, selected version-specific metadata, direct XML Defs and patch targets, plain XML save metadata. Alternative package IDs appeared in 1.6 | Complete LoadFolders.xml processing, conditional or custom patch operations, inherited XML evaluation, Harmony execution and mod-manager-specific sorting |
| Skyrim SE and Fallout 4 | Bounded TES4 header, MAST names and dependency presence. These adapters count plugin entries rather than original mod packages | BSA/BA2 and record contents, virtual manager overlays, winning record, archive and loose asset priority, full master ordering and LOOT rules |
| Project Zomboid | IDs, declared requirements and selected ordering hints. Build 42 introduced version-specific layouts. Specify the version when multiple versions coexist | Full virtual folder mapping, Lua execution, save activation and network synchronization |
| Bannerlord | Single-player module IDs, optional and required modules, declared versions, selected ordering and incompatibility fields. Attempts to read Version.xml | DLL interactions, complete module metadata extensions, entitlement, loader policy and actual object merge order |
| Gates of Hell | Name, version bounds, selected require declarations, candidate text IDs and ZIP-compatible resources | Full GEM grammar, nested content references, proprietary resource formats, runtime precedence and actual version compatibility |
| Generic | Hash and normalized-path comparisons, bounded ZIP members, candidate structured keys in supported formats, local rules and log matching | All game-specific activation, script evaluation, dependency inference and merge semantics. Hearts of Iron IV, Stellaris and Total War currently use this row |

Version strings can come from user input or available local files. A Steam build ID can help identify a change but cannot be interpreted as the game's semantic version. For all adapters, unsupported DLC checks, file formats, save inspection, loader priorities and compatibility rules remain unknown. No general-purpose patch discovery, automated launcher repair, code injection or remote crash submission is performed.
