# Diagnostic accuracy benchmark

Run node tests/accuracy/run.js from the repository root. Use --development to omit the held-out cases. Override MODSCOPE_ROOT to run another checkout and MODSCOPE_REPORT to change the report destination.

All cases are synthetic. No case estimates the probability of a real game crashing. Positive labels describe specific defects, conflicts, diagnostic checks or log associations, never runtime causality. A negative case is compatible under the tested rules only. The fixture names and metadata describe invented packages. All cases were specified by a separate benchmark author before running the benchmark. No external adjudication or population sampling was available.

The release uses 125 cases including 54 expected negatives, 68 expected positives and 3 unsupported or inconclusive cases. IDs after 113 form a separate holdout slice. The development split informed defect investigation. The holdout was withheld from development runs and scored once the rules were implemented. This is a small engineering check on authored fixtures, not an independent sample of players.

## Engineering targets

* High confidence precision 16.1% (35 correct, 183 extra). Target at least 95%.

* All supported issue recall 90.1% (includes weaker diagnostics). Target at least 90% for deterministic conflicts. See separate categories below.

* Expected negative cases with any warning 35.2%. Target under 5%.

* Missing explicit metadata requirements matched 12 of 13 (92.3%). Target 100%.

* Critical Files findings 0. Target zero based solely on shared paths.

## Measurement

Warnings from Low through Critical, plus scan errors, are counted. Informational overlap notices are excluded. A parser warning repeating the same mod’s structured error is deduplicated. A match requires an expected issue family, the declared evidence pattern in the title, category or file, and at least one expected owner. Each prediction can match only one label. Extra findings count even when a different finding was correct. No meaningful universe of issue-level true negatives exists, so TN is measured per configuration. A positive configuration is detected only when at least one expected issue matches. Unsupported cases are reported outside the rate denominators. A dash means no denominator.

The Logs slice tests reported package associations, plus grouping and normal-line controls in selected cases. No severity or fix grading is assigned to log associations. Confirmed and Strong (or High confidence) are high confidence. Exact affected-owner sets, severity agreement and recommended-action intent are graded among matched items only. Fix intent is a lexical check against predeclared intervention families, not proof that a change works. No external config changes are performed. The game and category slices use the primary subject of each scenario, including all extra findings on that fixture.

## Individual warnings or associations

| Slice | Cases | Unknown | TP | FP | FN | Precision | Recall | F1 | High confidence precision | Severity | Owners | Fix intent |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| All | 125 | 3 | 64 | 191 | 7 | 25.1% | 90.1% | 39.3% | 16.1% | 98.1% | 100.0% | 77.8% |
| Development | 113 | 3 | 57 | 188 | 6 | 23.3% | 90.5% | 37.0% | 14.3% | 97.9% | 100.0% | 75.0% |
| Held out | 12 | 0 | 7 | 3 | 1 | 70.0% | 87.5% | 77.8% | 62.5% | 100.0% | 100.0% | 100.0% |
| game · Bannerlord | 6 | 0 | 3 | 1 | 0 | 75.0% | 100.0% | 85.7% | 66.7% | 100.0% | 100.0% | 100.0% |
| game · CK3 | 40 | 1 | 21 | 165 | 1 | 11.3% | 95.5% | 20.2% | 5.2% | 94.1% | 100.0% | 82.4% |
| game · Fallout4 | 3 | 0 | 2 | 1 | 1 | 66.7% | 66.7% | 66.7% | 66.7% | 100.0% | 100.0% | 100.0% |
| game · Gates | 2 | 0 | 1 | 0 | 0 | 100.0% | 100.0% | 100.0% | — | 100.0% | 100.0% | 0.0% |
| game · Generic | 15 | 0 | 7 | 4 | 1 | 63.6% | 87.5% | 73.7% | 33.3% | 100.0% | 100.0% | 16.7% |
| game · RimWorld | 18 | 0 | 12 | 2 | 0 | 85.7% | 100.0% | 92.3% | 100.0% | 100.0% | 100.0% | 90.0% |
| game · Skyrim | 7 | 1 | 5 | 0 | 0 | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 50.0% |
| game · WOTC | 28 | 1 | 9 | 18 | 4 | 33.3% | 69.2% | 45.0% | 30.4% | 100.0% | 100.0% | 100.0% |
| game · Zomboid | 6 | 0 | 4 | 0 | 0 | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% |
| category · Classes | 6 | 0 | 2 | 7 | 0 | 22.2% | 100.0% | 36.4% | 22.2% | 100.0% | 100.0% | 100.0% |
| category · Configuration | 12 | 0 | 1 | 9 | 2 | 10.0% | 33.3% | 15.4% | 0.0% | 100.0% | 100.0% | 100.0% |
| category · Definitions | 24 | 0 | 9 | 165 | 1 | 5.2% | 90.0% | 9.8% | 0.6% | 100.0% | 100.0% | 100.0% |
| category · Dependency | 40 | 0 | 29 | 3 | 2 | 90.6% | 93.5% | 92.1% | 90.6% | 100.0% | 100.0% | 93.1% |
| category · Files | 7 | 0 | 1 | 3 | 0 | 25.0% | 100.0% | 40.0% | 33.3% | 100.0% | 100.0% | 100.0% |
| category · Installation | 12 | 0 | 10 | 1 | 2 | 90.9% | 83.3% | 87.0% | 0.0% | 100.0% | 100.0% | 0.0% |
| category · Logs | 18 | 0 | 10 | 3 | 0 | 76.9% | 100.0% | 87.0% | — | — | 100.0% | — |
| category · Records | 1 | 1 | 0 | 0 | 0 | — | — | — | — | — | — | — |
| category · Runtime | 1 | 1 | 0 | 0 | 0 | — | — | — | — | — | — | — |
| category · Saves | 1 | 1 | 0 | 0 | 0 | — | — | — | — | — | — | — |
| category · Version | 3 | 0 | 2 | 0 | 0 | 100.0% | 100.0% | 100.0% | 100.0% | 50.0% | 100.0% | 100.0% |

## Entire configurations

| Slice | TP | FP | FN | Precision | Recall | F1 | TN | False positive rate |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| All | 61 | 19 | 7 | 76.3% | 89.7% | 82.4% | 35 | 35.2% |
| Development | 55 | 18 | 6 | 75.3% | 90.2% | 82.1% | 31 | 36.7% |
| Held out | 6 | 1 | 1 | 85.7% | 85.7% | 85.7% | 4 | 20.0% |
| game · Bannerlord | 3 | 0 | 0 | 100.0% | 100.0% | 100.0% | 3 | 0.0% |
| game · CK3 | 20 | 5 | 1 | 80.0% | 95.2% | 87.0% | 13 | 27.8% |
| game · Fallout4 | 1 | 0 | 1 | 100.0% | 50.0% | 66.7% | 1 | 0.0% |
| game · Gates | 1 | 0 | 0 | 100.0% | 100.0% | 100.0% | 1 | 0.0% |
| game · Generic | 7 | 2 | 1 | 77.8% | 87.5% | 82.4% | 5 | 28.6% |
| game · RimWorld | 11 | 2 | 0 | 84.6% | 100.0% | 91.7% | 5 | 28.6% |
| game · Skyrim | 5 | 0 | 0 | 100.0% | 100.0% | 100.0% | 1 | 0.0% |
| game · WOTC | 9 | 10 | 4 | 47.4% | 69.2% | 56.3% | 4 | 71.4% |
| game · Zomboid | 4 | 0 | 0 | 100.0% | 100.0% | 100.0% | 2 | 0.0% |
| category · Classes | 2 | 3 | 0 | 40.0% | 100.0% | 57.1% | 1 | 75.0% |
| category · Configuration | 1 | 6 | 2 | 14.3% | 33.3% | 20.0% | 3 | 66.7% |
| category · Definitions | 8 | 6 | 1 | 57.1% | 88.9% | 69.6% | 9 | 40.0% |
| category · Dependency | 27 | 1 | 2 | 96.4% | 93.1% | 94.7% | 10 | 9.1% |
| category · Files | 1 | 2 | 0 | 33.3% | 100.0% | 50.0% | 4 | 33.3% |
| category · Installation | 10 | 0 | 2 | 100.0% | 83.3% | 90.9% | 0 | — |
| category · Logs | 10 | 1 | 0 | 90.9% | 100.0% | 95.2% | 7 | 12.5% |
| category · Records | 0 | 0 | 0 | — | — | — | 0 | — |
| category · Runtime | 0 | 0 | 0 | — | — | — | 0 | — |
| category · Saves | 0 | 0 | 0 | — | — | — | 0 | — |
| category · Version | 2 | 0 | 0 | 100.0% | 100.0% | 100.0% | 1 | 0.0% |

## Per-case discrepancy ledger

Evidence patterns use slash in place of regex alternation in this table. See tests/accuracy/cases.js for original expected labels. Up to three distinct extra warning names are displayed per row, while metrics count every warning.

| ID | Game | Synthetic scenario | Expected | Matched | Missed | Extra | Other discrepancies |
|---|---|---|---|---|---|---|---|
| 1 | CK3 | Conversion absent under a submod | absent I Realm | 1 |  |  |  |
| 2 | CK3 | Registered core disabled | disabled N+C disabl/inactiv/not active/not enabled | 1 |  |  |  |
| 3 | CK3 | Bridge missing its maritime parent | absent P Islands | 1 |  |  |  |
| 4 | CK3 | Bridge before one required parent | order I+P order/precede/before/after/earlier/later | 1 |  |  | fix intent unverified |
| 5 | CK3 | Complete conversion and two-parent patch chain | no warning | 0 |  |  |  |
| 6 | CK3 | Inactive collection unrelated to current playset | no warning | 0 |  | Dependency Missing or external requirement: Realm |  |
| 7 | CK3 | Conversion and submod with reciprocal dependencies | cycle A+B cycle/circular/cyclic | 1 |  | Order Submod should precede Realm |  |
| 8 | CK3 | Unrelated title and duplicate remote identity | duplicate A+B duplicate/shared id/same id | 1 |  |  |  |
| 9 | CK3 | Separate traits in one category | no warning | 0 |  |  |  |
| 10 | CK3 | Two identical scripted effect bodies | no warning | 0 |  |  |  |
| 11 | CK3 | Same scripted effect, different reward | collision A+B mint_effect | 1 |  |  |  |
| 12 | CK3 | Same trigger, incompatible predicates | collision A+B age_trigger | 1 |  |  |  |
| 13 | CK3 | Duplicate event ID across filenames | collision A+B crown\.101 | 1 |  |  |  |
| 14 | CK3 | Separate events sharing namespace | no warning | 0 |  |  |  |
| 15 | CK3 | Disabled mod cannot shadow active event | no warning | 0 |  | Definitions Shared record • events/crown.2 events/new.txt |  |
| 16 | CK3 | Event draws a trait from another mod | no warning | 0 |  |  |  |
| 17 | CK3 | Missing scripted trigger called in a nested scope | reference A oath_kept_trigger | 1 |  |  |  |
| 18 | CK3 | Missing trait and missing dependency together | absent A Tournaments, reference A local_hero | 2 |  |  |  |
| 19 | CK3 | Unused conversion path replacement | no warning | 0 |  |  |  |
| 20 | CK3 | Replacement drops a referenced base culture | reference A+T sunset | 0 | reference A+T sunset |  |  |
| 21 | CK3 | Third mod supplies the referenced trait | no warning | 0 |  |  |  |
| 22 | CK3 | Intentional portrait override | no warning | 0 |  | Files Different content at one path gfx/portraits/face.dds |  |
| 23 | CK3 | Explicit translated wording override | no warning | 0 |  | Definitions Shared record • loc/english/motto localization/english/a_l_english.yml |  |
| 24 | CK3 | Heavy layered texture package | no warning | 0 |  | Files Different content at one path gfx/map/tile0.dds, Files Different content at one path gfx/map/tile1.dds, Files Different content at one path gfx/map/tile10.dds (+157) |  |
| 25 | CK3 | Supported patch wildcard | no warning | 0 |  |  |  |
| 26 | CK3 | Older declaration is a check, no proven conflict | version A 1\.10 | 1 |  |  | severity Moderate vs Low |
| 27 | CK3 | Truncated script block | parse A rupture\.txt/unclosed/unbalanced | 1 |  |  | fix intent unverified |
| 28 | CK3 | Unclosed descriptor dependencies | parse A descriptor/unclosed/unbalanced | 1 |  |  | fix intent unverified |
| 29 | WOTC | Different base classes | no warning | 0 |  | Files Different content at one path config/xcomengine.ini |  |
| 30 | WOTC | Two replacements for one UI class | collision A+B UIPawn | 1 |  | Files Different content at one path config/xcomengine.ini |  |
| 31 | WOTC | Same replacement registered twice | no warning | 0 |  |  |  |
| 32 | WOTC | Inactive alternative class provider | no warning | 0 |  | Definitions Shared class • class/x2ability config/xcomengine.ini, Files Different content at one path config/xcomengine.ini |  |
| 33 | WOTC | Remove an override before replacing it | no warning | 0 |  | Definitions Shared class • class/loot config/xcomengine.ini, Files Different content at one path config/xcomengine.ini |  |
| 34 | WOTC | Weapon tier additions coexist | no warning | 0 |  | Files Different content at one path config/xcomgame.ini |  |
| 35 | WOTC | Append unique identical template | no warning | 0 |  |  |  |
| 36 | WOTC | Different scalar settings | no warning | 0 |  | Files Different content at one path config/xcomgame.ini |  |
| 37 | WOTC | Deliberately repeated array elements | no warning | 0 |  |  |  |
| 38 | WOTC | Different weapon costs | collision A+B Cost | 1 |  | Files Different content at one path config/xcomgame.ini |  |
| 39 | WOTC | Explicit array removal of earlier addition | collision A+B Enemies/Viper | 0 | collision A+B Enemies/Viper | Files Different content at one path config/xcomgame.ini |  |
| 40 | WOTC | Clear list after additions | collision A+B Loot | 0 | collision A+B Loot | Files Different content at one path config/xcomgame.ini |  |
| 41 | WOTC | Remove unrelated value | no warning | 0 |  | Files Different content at one path config/xcomgame.ini |  |
| 42 | WOTC | Same key scoped to two soldier types | no warning | 0 |  | Files Different content at one path config/xcomgame.ini |  |
| 43 | WOTC | Independent settings on one class across configs | no warning | 0 |  |  |  |
| 44 | WOTC | Missing community framework declared via local manifest | absent A CoreLibrary | 1 |  |  |  |
| 45 | WOTC | Duplicate DLC identity across folders | duplicate A+B duplicate/shared id/same id | 1 |  |  |  |
| 46 | WOTC | Disabled required expansion layer | disabled A+B disabl/inactiv/not active/not enabled | 1 |  |  |  |
| 47 | WOTC | Mutually exclusive overhaul rules | incompatible A+B incompat/exclusive | 1 |  |  |  |
| 48 | WOTC | Out of range framework version | version A+B 2\.0/version/range | 1 |  |  |  |
| 49 | WOTC | Many soldier templates in one INI | no warning | 0 |  | Files Different content at one path config/xcomgame.ini |  |
| 50 | WOTC | Highlander RequiredMods list declares missing provider | absent A Toolkit | 0 | absent A Toolkit |  |  |
| 51 | WOTC | DLC target explicitly requires expansion on base game | absent A xpack/chosen/expansion/wotc | 0 | absent A xpack/chosen/expansion/wotc |  |  |
| 52 | RimWorld | Required package absent | absent A framework | 1 |  |  |  |
| 53 | RimWorld | Explicitly incompatible package IDs | incompatible A+B incompat/exclusive | 1 |  |  |  |
| 54 | RimWorld | Disable incompatible counterpart | no warning | 0 |  |  |  |
| 55 | RimWorld | Before relationship inverted | order A+B order/precede/before/after/earlier/later | 1 |  |  |  |
| 56 | RimWorld | Later priority when target is absent is advisory | no warning | 0 |  |  |  |
| 57 | RimWorld | RimWorld partial dependency chain | absent A studio\.lib | 1 |  |  |  |
| 58 | RimWorld | Mixed case package reference | no warning | 0 |  |  |  |
| 59 | RimWorld | Ambiguous active package ID | duplicate A+B duplicate/shared id/same id | 1 |  |  |  |
| 60 | RimWorld | Competing ThingDefs | collision A+B Coal | 1 |  |  |  |
| 61 | RimWorld | DefName in two distinct Def types | no warning | 0 |  |  |  |
| 62 | RimWorld | Distinct patch additions | no warning | 0 |  | Definitions Shared record • operation/defs/thingdef[defname="steel"]/comps patches/nutrition.xml |  |
| 63 | RimWorld | Two replace operations targeting one XPath | collision A+B xpath/comps/Steel/patch | 1 |  |  |  |
| 64 | RimWorld | Inactive game version does not supply defs | no warning | 0 |  | Definitions Shared record • thingdef/widget 1.4/defs/one.xml |  |
| 65 | RimWorld | Malformed About XML | parse A About/invalid XML | 1 |  |  | fix intent unverified |
| 66 | Skyrim | Master not installed | absent River.esp Fish\.esm | 1 |  |  |  |
| 67 | Skyrim | Master present but manually disabled | disabled River.esp+Fish.esm disabl/inactiv/not active/not enabled | 1 |  |  |  |
| 68 | Skyrim | Plugin depends on earlier plugin | no warning | 0 |  |  |  |
| 69 | Skyrim | Patch above one parent | order Town.esp+Bridge.esp order/precede/before/after/earlier/later | 1 |  |  | fix intent unverified |
| 70 | Skyrim | Damaged TES4 signature | parse Smoke.esp header/TES4/Smoke\.esp | 1 |  |  | fix intent unverified |
| 71 | Fallout4 | Two absent masters in one header | absent Ammo.esp Red\.esm, absent Ammo.esp Steel\.esm | 2 |  |  |  |
| 72 | Fallout4 | Light master loaded first | no warning | 0 |  |  |  |
| 73 | Bannerlord | Optional library absent | no warning | 0 |  |  |  |
| 74 | Bannerlord | Missing module ID | absent A Weapons | 1 |  |  |  |
| 75 | Bannerlord | Hard module cycle | cycle A+B cycl/circular | 1 |  | Order Strings should precede Bows |  |
| 76 | Bannerlord | Module ID resolves despite different folder | no warning | 0 |  |  |  |
| 77 | Zomboid | Missing comma-separated library | absent B Parts | 1 |  |  |  |
| 78 | Zomboid | Installed framework not selected | disabled A+B disabl/inactiv/not active/not enabled | 1 |  |  |  |
| 79 | Zomboid | Installation folders unrelated to IDs | no warning | 0 |  |  |  |
| 80 | Zomboid | Self dependency | cycle A cycl/circular/self | 1 |  |  |  |
| 81 | Gates | Two kits reference distinct unit files | no warning | 0 |  |  |  |
| 82 | Gates | Corrupt ZIP-shaped resource package | parse A archive/pak/zip/end of central | 1 |  |  | fix intent unverified |
| 83 | Generic | Shared equal hashes under differently cased paths | no warning | 0 |  |  |  |
| 84 | Generic | Unrelated registries in different directories | no warning | 0 |  |  |  |
| 85 | Generic | Disabled copy with opposing defaults | no warning | 0 |  | Files Different content at one path data/settings.ini, Definitions Shared setting • system/limit data/settings.ini |  |
| 86 | Generic | Local explicit incompatibility independent of filenames | incompatible A+B incompat/exclusive | 1 |  |  |  |
| 87 | Generic | Unrelated readme text | no warning | 0 |  | Files Different content at one path readme.md |  |
| 88 | Generic | Inert multi-provider same shared binary | no warning | 0 |  |  |  |
| 89 | Generic | Malformed JSON asset | parse A item\.json/JSON | 1 |  |  | fix intent unverified |
| 90 | Generic | Truncated central directory | parse A broken.zip/archive/end of central | 1 |  |  | fix intent unverified |
| 91 | Generic | Broken structured VDF | parse A vdf/keyvalues | 1 |  |  | fix intent unverified |
| 92 | Generic | Zero-byte module binary | parse A empty/engine\.dll/zero.byte | 0 | parse A empty/engine\.dll/zero.byte |  |  |
| 93 | Generic | Hostile XML document type | parse A XML/DOCTYPE | 1 |  |  | fix intent unverified |
| 94 | Generic | Malformed YAML sequence | parse A yaml/sequence | 1 |  |  | fix intent unverified |
| 95 | CK3 | Repeated event ID with changing timestamp | association A | 1 |  |  |  |
| 96 | CK3 | Trigger absent without known provider | no warning | 0 |  |  |  |
| 97 | CK3 | Missing shader cites texture path | association A | 1 |  |  |  |
| 98 | CK3 | Matching event exclusively in disabled package | no warning | 0 |  |  |  |
| 99 | CK3 | Ambiguous missing alias has no provider | no warning | 0 |  |  |  |
| 100 | CK3 | Context switch cites exact scripted effect | association A | 1 |  |  |  |
| 101 | CK3 | Exception after death does not establish attribution | no warning | 0 |  |  |  |
| 102 | WOTC | Successful plugin load is not an error | no warning | 0 |  | association A, normal line classified as error |  |
| 103 | WOTC | Explicit mod name in error | association A | 1 |  |  |  |
| 104 | Skyrim | Missing master mentions dependent plugin | association Amber.esp | 1 |  |  |  |
| 105 | RimWorld | Package ID in Harmony warning | association A | 1 |  |  |  |
| 106 | RimWorld | Missing XML definition referenced by exact owner | association A | 1 |  |  |  |
| 107 | Zomboid | Fatal exception unrelated to installed content | no warning | 0 |  |  |  |
| 108 | Bannerlord | Display name cited by module loader | association A | 1 |  |  |  |
| 109 | Generic | Silently loaded metadata does not implicate provider | no warning | 0 |  |  |  |
| 110 | Generic | Path matching beats same basename | association A | 1 |  | association B |  |
| 111 | Skyrim | Different form IDs inside BSA archives | unsupported | — |  |  | BSA and record parser required |
| 112 | WOTC | Two packages generate the same runtime template | unsupported | — |  |  | Runtime script execution prohibited |
| 113 | CK3 | Compressed save linked to retired conversion | unsupported | — |  |  | Compressed CK3 save needs unsupported decompression or decoding |
| 114 | CK3 | Second parent dependency disabled under a bridge | disabled P+B disabl/inactiv/not active/not enabled | 1 |  |  |  |
| 115 | CK3 | Scoped character trait assigned at event time | no warning | 0 |  |  |  |
| 116 | CK3 | Competing inherited trait value | collision A+B brave_oath | 1 |  |  |  |
| 117 | RimWorld | Missing two independent frameworks | absent A studio\.wood, absent A studio\.iron | 2 |  |  |  |
| 118 | RimWorld | Same def type in disjoint item registries | no warning | 0 |  |  |  |
| 119 | WOTC | Case variant base class | collision A+B UnitPanel | 1 |  | Files Different content at one path config/xcomengine.ini |  |
| 120 | WOTC | Mixed new scalar and array in one section | no warning | 0 |  | Files Different content at one path config/xcomgame.ini |  |
| 121 | Zomboid | One expansion deactivated while library present | disabled C+B disabl/inactiv/not active/not enabled | 1 |  |  |  |
| 122 | Bannerlord | Mixed required and optional modules | no warning | 0 |  |  |  |
| 123 | CK3 | Referenced culture definition | association A | 1 |  |  |  |
| 124 | Generic | Names that are substrings are insufficient | no warning | 0 |  |  |  |
| 125 | Fallout4 | Truncated TES4 record body | parse Drops.esp Drops\.esp/TES4/truncat | 0 | parse Drops.esp Drops\.esp/TES4/truncat | Dependency Missing or external requirement: R |  |
