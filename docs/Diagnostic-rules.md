# Diagnostic rules, evidence and source register

Research snapshot **18 December 2026 UTC**, covering the ModScope 0.2 adapters. Dates are retrieval dates from the engineering environment. Workshop pages change in place and cached descriptions can describe different game releases. Always compare the installed edition, mod version, changelog and author instructions before changing a collection. These sources describe formats and declared behaviour, without certifying a particular installation.

See [public sample validation](Public-validation.md) for the replay of named AGOT Submod Core files, Highlander and LWOTC configuration, two issue reports and the 481-item collection membership. The [accuracy report](Accuracy.md) evaluates synthetic cases separately.

## Reading evidence

A severity describes the potential impact of the **specific observation**. Confidence describes the evidence for that observation. Confirmed can mean two hashes are identical or an indexed requirement is absent. Neither observation predicts a crash. Strong means direct but incomplete evidence, Moderate means a plausible conflict requiring context, Weak means a heuristic and Unknown indicates insufficient evidence. Informational findings may still be useful when comparing a working profile.

ModScope keeps a Workshop receipt, folder existence, pending download and checklist state separate. The activation file may be stale. Unknown or ambiguous activation calls for manual verification. For personal rules, use stable IDs where possible and retain the original source and version range. Automatic fixes are unavailable. Use proposed order changes in a duplicate profile and test with a separate save copy.

| Evidence | Decision | Important limit |
| --- | --- | --- |
| Same normalized path and SHA-256 | Keep the overlap available for inspection. Matching bytes alone need no repair | Identical files can still register duplicate IDs |
| Different bytes, same path | Show every provider. Apply a last-provider prediction only for supported ordered loose paths | Archives may not be mounted. Case folding may collapse paths that are distinct on Linux |
| JSON or INI with an accessible base and two providers | Compare changed fields against the base. A left-only change and right-only change can coexist in theory | This comparison cannot prove the engine combines the fields. Repeated INI fields are reduced to the last value for this view |
| Conflicting definitions | Match identifiers and contexts, even across different filenames. Review all enabled providers and any patch | There is no general rule that the last mod wins. The presence of a file named patch proves no resolution |
| Required, optional, ordering or incompatible declarations | Check available identities, active state, duplicates, mandatory constraints and ordering preferences separately | An absent provider can be external content or DLC. Personal rules reflect user assertions |
| Proposed order | Compare declared constraints against the current enabled set. Keep existing order where possible, respect pins and report cycles. Re-evaluate supported loose-file winners | Stable sorting is a constrained proposal. It cannot repair incompatible scripts or establish runtime hook order |

Steam references include Valve's [ISteamUGC item state flags](https://partner.steamgames.com/doc/api/ISteamUGC#EItemState), the [ValveKeyValue format library](https://github.com/ValveResourceFormat/ValveKeyValue) and [steamlocate application data](https://github.com/WilliamVenner/steamlocate-rs/blob/master/src/app.rs). ModScope reads local text KeyValues in libraryfolders.vdf, appmanifest and appworkshop files. It does not contact ISteamUGC or infer subscription from a directory. A Steam build number has no general mapping to the author's version declaration.

## Crusader Kings III

The community-maintained Paradox [Mod structure](https://ck3.paradoxwikis.com/Mod_structure) and [Modding guide](https://ck3.paradoxwikis.com/Modding) distinguish several different mechanisms.

* A lower entry in a playset replaces an earlier loose file at the same path. Scope the lookup to enabled, ordered entries. This replacement covers the whole file. Matching identifiers in **different** files require a separate check.
* A descriptor's replace_path suppresses vanilla content in that directory. ModScope records an affected reference when the indexed base definition disappears and no visible provider restores it. This rule does not establish that the directory is cleared from every other mod.
* For scripted triggers and defines the guide describes later ASCII filenames taking priority. ModScope gives a conditional prediction on simple unique filenames within a common directory. Scripted effects receive a more tentative explanation. GUI types and templates can follow first-loaded precedence and do not receive this prediction.
* For events and characters, CK3 1.20 introduced id_override_priority and history_override_priority. A unique higher positive priority can explain an intentional override when the game version supports it. A tie, missing version, or a different database needs further examination. Inspect database_conflicts.log and the surviving source files.
* Localisation comparison uses a language header and key. A replace directory suggests deliberate translation. An absent static target or suffix resembling a scripted trigger can also be a dynamic key, engine primitive, DLC definition or skipped file. Confirm in the relevant log and reproduction scenario.
* supported_version may have four numeric components or wildcards. A version mismatch warrants author and changelog review. It establishes no functional incompatibility by itself.

### Workshop evidence for AGOT and related items

Each linked title is the original Workshop item. Items are paired by ID. The Required items section supports a dependency on that item. It does not specify a universally valid total order among submods. Versions refer to the retrieved descriptions where available, not necessarily today's installed builds.

| Workshop item | Evidence and limits |
| --- | --- |
| [A Game of Thrones · 2962333032](https://steamcommunity.com/sharedfiles/filedetails/?id=2962333032) | The fetched page describes AGOT Beta 0.5.2.1 for CK3 1.19.0.6. Do not extrapolate that pairing to other builds |
| [AGOT Submod Core · 3034473189](https://steamcommunity.com/sharedfiles/filedetails/?id=3034473189) | Requires AGOT. Intended to coordinate shared files for participating mods. It does not settle every competing edit |
| [AGOT+ · 2950245430](https://steamcommunity.com/sharedfiles/filedetails/?id=2950245430) | Lists AGOT and Submod Core. Description references AGOT 0.5.2.1 |
| [Valyrian Steel](https://steamcommunity.com/sharedfiles/filedetails/?id=2962713441), [Armor of the Kingsguard](https://steamcommunity.com/sharedfiles/filedetails/?id=2963453899), [Crowns of Westeros](https://steamcommunity.com/sharedfiles/filedetails/?id=2995674648), [Legacy Of The Dragon](https://steamcommunity.com/sharedfiles/filedetails/?id=3101422928), [The Golden Company](https://steamcommunity.com/sharedfiles/filedetails/?id=3412222811), [Brightboar](https://steamcommunity.com/sharedfiles/filedetails/?id=3459939229) | Each fetched Required items list contains AGOT and Submod Core. Verify historical versions separately |
| [AGOT Micro · 3254254511](https://steamcommunity.com/sharedfiles/filedetails/?id=3254254511) | Requires AGOT. The author explicitly places Micro below AGOT to replace textures. This is an expected override |
| [AGOT+ Purple Eyes Restoration · 3409168338](https://steamcommunity.com/sharedfiles/filedetails/?id=3409168338) | The description requests loading after AGOT+ and House Velaryon mods. ModScope can express a preference for the identified AGOT+ item. No additional parent is inferred from a name |
| [More Valyrian Steel · 3573203384](https://steamcommunity.com/sharedfiles/filedetails/?id=3573203384) | Requires AGOT. The author names [AGOT – Valyrian Houses · 2964619813](https://steamcommunity.com/sharedfiles/filedetails/?id=2964619813) as incompatible. Confirm that this warning still applies to both installed releases. Similar names do not establish a requirement on Valyrian Steel |
| [VIET Events · 2227658180](https://steamcommunity.com/sharedfiles/filedetails/?id=2227658180) | The retrieved description references 1.21.0 for CK3 1.21.x and mentions a game rule for historical references in conversion settings. No blanket AGOT conflict is inferred |

## XCOM 2 and War of the Chosen

* [Alternative Mod Launcher source](https://github.com/X2CommunityCore/xcom2-launcher/tree/98ff420ec9cba2167f6ddf0e1abd26fd5f852181/xcom2-launcher/xcom2-launcher) and [Highlander dependency documentation in source](https://github.com/X2CommunityCore/X2WOTCCommunityHighlander/blob/27d47761d2f76bdb29fba6326516741ab8e741d3/X2WOTCCommunityHighlander/Src/XComGame/Classes/CHModDependency.uc) distinguish case-insensitive DLCName, derived from the .XComMod filename, from the runtime DLCIdentifier. The latter identifies download-content hooks. Use the former for ActiveMods. PublishedFileID on a local development copy does not prove Workshop installation.
* [Highlander run order](https://github.com/X2CommunityCore/X2WOTCCommunityHighlander/blob/27d47761d2f76bdb29fba6326516741ab8e741d3/X2WOTCCommunityHighlander/Src/XComGame/Classes/CHDLCRunOrder.uc) and [robojumper's load-order analysis](https://robojumper.github.io/too-real/load-order/) explain why the launcher list cannot settle runtime execution. ModScope checks selected CHModDependency sections in Config/XComGame.ini, including requirements, incompatibilities, suppression declarations and minimum Highlander versions. A requirement can be provided by another mod. Unknown provider versions stay unverified.
* [Unreal Engine 3 configuration files](https://docs.unrealengine.com/udk/Three/ConfigurationFiles.html) describes unique addition (+), duplicate-capable append (.), exact removal (-) and clearing a key (!). ModScope preserves the textual member for removal checks and models presence within one provider. It does not predict final multiplicity or cross-file order. Distinct additions alone are not grounds for a warning. A removal matching an addition elsewhere, a clear, or opposing scalar assignments merits comparison.
* Different replacements for one BaseGameClass in Config/XComEngine.ini under Engine.Engine deserve closer attention than an overlap in a private configuration. Check for a consolidated provider. Class and template behaviour implemented in binaries or scripts remains unobserved.
* [Highlander Workshop entry](https://steamcommunity.com/sharedfiles/filedetails/?id=1134256495) displayed v1.32.1. [Marbozir's Amalgamation Modlist](https://steamcommunity.com/sharedfiles/filedetails/?id=3348448747) provides a public collection example. A collection listing cannot establish individual file versions, launcher activation or gameplay compatibility.

## Additional adapters

* **RimWorld.** [About.xml](https://rimworldwiki.com/wiki/Modding_Tutorials/About.xml) documents version-specific dependency lists, package IDs, alternative IDs in 1.6+, ordering hints, forced directions and declared incompatibility. [Folder rules](https://rimworldwiki.com/wiki/Modding_Tutorials/Mod_Folder_Structure) describe the root, Common and nearest compatible version directory from 1.1, with exceptions such as LoadFolders.xml. Check the game version before treating versioned content as active. [Patch operations](https://rimworldwiki.com/wiki/Modding_Tutorials/PatchOperations) can cooperate on the same XPath. Compare direct Defs by type and defName. Distinct Add or Insert operations can coexist. Replace and Remove may discard an earlier change. Similar-looking XPath expressions, custom classes and runtime Harmony patches need separate investigation. [Harmony About.xml](https://github.com/pardeike/HarmonyRimWorld/blob/master/About/About.xml) supplies a public package example.
* **Skyrim SE and Fallout 4.** [UESP's TES4 header](https://en.uesp.net/wiki/Skyrim_Mod:Mod_File_Format/TES4) describes master metadata. [libloadorder's starred list handling](https://github.com/Ortham/libloadorder/blob/master/src/load_order/asterisk_based.rs) and [game settings](https://github.com/Ortham/libloadorder/blob/master/src/game_settings.rs) document implicit official plugins, additional content lists and Fallout 4 test-file exceptions. Check MAST names against indexed providers. Header evidence alone cannot identify a winning form record or archive resource.
* **Project Zomboid.** See [mod.info](https://pzwiki.net/wiki/Mod.info), [mod structure](https://pzwiki.net/wiki/Mod_structure) and [server settings](https://pzwiki.net/wiki/Server_settings). Build 42 supports common and numbered directories. A Workshop item may contain multiple internal mod IDs. Check the ID and require fields separately from the Workshop folder. A server configuration is evidence for that server only. Exact Build 42 minor-version behaviour can change.
* **Bannerlord.** The [SubModule reference](https://docs.bannerlordmodding.com/_xmldocs/submodule.html) and [BUTR launcher fixture](https://github.com/BUTR/Bannerlord.LauncherManager/blob/master/src/Bannerlord.LauncherManager.Native.TypeScript/test/Modules/Bannerlord.UIExtenderEx/SubModule.xml) show module IDs, versions and dependencies. XML assets with a common registry name can combine while individual object IDs collide. Treat shared XML keys as leads. The adapter cannot determine object-level winners from the registry name.
* **Gates of Hell.** Public examples include [a v1.046.0 mod.info](https://github.com/Jim00000/superman/blob/v1.046.0-mod/mod.info) and a community manager's [options.set](https://github.com/alexbdka/goh-mod-manager/blob/main/tests/resources/options.set) and [mod.info](https://github.com/alexbdka/goh-mod-manager/blob/main/tests/resources/mod.info) fixtures. These support bounded brace-form inspection and activation hints. They do not define a complete engine grammar, version policy or binary archive format.

### Suggested fixes for log messages

ModScope proposes a specific change for a grouped log message only when the scan indexed the identifier, file or plugin that the message names. The proposal uses exact lookups, never similar names.

| Message shape | Indexed evidence | Suggested fix |
| --- | --- | --- |
| Missing master | Master absent, disabled, or ordered below the plugin that needs it | Install it, enable it, or move it above the dependent plugin |
| Missing or unknown identifier | Defined only by a disabled mod | Enable that mod, or disable the mods that use the identifier |
| Missing or unknown identifier | Base definition removed by a replace_path | Restore the definition below the replacing mod, or disable the user |
| Missing or unknown identifier | Defined by a loaded mod | Check that file and line for an earlier syntax error, a skipped version folder or a later removal |
| Duplicate or already defined | Two or more loaded mods define it | Keep one, or load a patch that merges them last |
| Harmony or patching failure, version mismatch | The line names a loaded mod | Update that mod, then test it alone with its requirements |

Scope and event target failures are runtime context problems and do not receive a missing definition fix. Every proposal carries its basis and a confidence level. Test it in a duplicate playset before changing the real one.

## Runtime evidence

Sessions are inferred from file and startup markers, then grouped by normalized message within a session. Counts and timestamps describe repetition. A direct, unique active path or definition match is stronger than a name, shared basename, caller reference or related namespace. Unknown activation weakens the association. Disabled and missing items can explain references without participating in the active ranking. An explicit different game identity can suppress attribution.

A warning about a missing animation, shader, alias or Harmony patch can accompany a working session. Compare the same action in a successful run. A reproducible broken lookup with a documented removed source is worth testing before unrelated warnings. Fatal exceptions, access violations and memory errors warrant investigation even when no mod is identified. Neither the final line, chronology after an event, nor message volume proves causation. Reproduce the specific symptom with controls and a duplicate playset before acting on a suspected provider.
