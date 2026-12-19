// Crusader Kings III override rules the Patch Builder relies on. Each rule names
// its source so it can be checked again when the game changes. Summary with
// links: docs/CK3-Modding-Rules.md.
//   [tiger]  ck3-tiger validator (github.com/amtep/tiger), which models the
//            game's loader and records in-game tests in its comments. Rules
//            here were read at tag v1.19.0 (the release for CK3 1.19) and on
//            master (CK3 1.21.2, Dec 2026) where they differ.
//   [wiki]   CK3 modding wiki (ck3.paradoxwikis.com/Modding, /Localization,
//            /Mod_structure).
// Files: a mod file at the same relative path replaces every earlier copy,
// including the game's own [tiger fileset.rs finalize, wiki Modding]. Files load
// in order of their relative path, compared component by component, across the
// game and every mod; equal paths keep the last mod's copy [tiger fileset.rs
// FileEntry::cmp]. The wiki calls this "ASCIIbetical" order: 01_x.txt loads
// after 00_x.txt, and uppercase sorts before lowercase.
//
// Partial-override prefixes (INJECT:, REPLACE:, TRY_INJECT:, TRY_REPLACE:,
// REPLACE_OR_CREATE:, INJECT_OR_CREATE:) are Victoria 3 and Europa Universalis V
// features. tiger only accepts them when Game::is_vic3() || Game::is_eu5()
// [tiger db.rs add_inner, helpers.rs item_prefix_should], including on master
// for CK3 1.21.2, and the CK3 1.19 patch notes list no such change. CK3 reads
// `INJECT:brave` as an object literally named "INJECT:brave". The Patch Builder
// therefore never writes them for CK3.
const p = require("path").posix;

const PREFIXES = false;

// Languages CK3 loads [tiger data/localization.rs Language, ck3 feature].
const LANGS = [
  "english",
  "spanish",
  "french",
  "german",
  "russian",
  "korean",
  "simp_chinese",
  "japanese",
  "polish",
];

// `version` is "major.minor" (or longer); returns [major, minor] or null.
function ver(version) {
  let m = String(version || "").match(/^(\d+)\.(\d+)/);
  return m ? [+m[1], +m[2]] : null;
}
const atLeast = (version, major, minor) => {
  let v = ver(version);
  return !!v && (v[0] > major || (v[0] === major && v[1] >= minor));
};

// rule:     who wins when two files define the same name
//           Last wins | First wins | Combined | Appended | Duplicate | Whole file
// object:   how the Patch Builder may patch a cross-file conflict here
//           "last"    ship the chosen definition in a file that loads last
//           "defines" ship single NAMESPACE.KEY values in a file that loads last
//           null      Report only (no safe object-level patch)
// encoding: "bom"     UTF-8 with BOM expected [tiger pdxfile.rs PdxFile::read]
//           "detect"  UTF-8 with BOM, otherwise read as Windows-1252
//                     [tiger pdxfile.rs read_detect_encoding]
//           "optional" UTF-8, BOM optional
const RULES = [
  {
    test: /^localization\/(.+\/)?replace\//,
    rule: "Last wins",
    object: null,
    encoding: "bom",
    detail:
      "Localisation in a folder named replace: a later definition replaces an earlier one, whatever folder that came from.",
    source:
      "tiger data/localization.rs is_replace_path; wiki Localization (localization/replace/<lang> and localization/<lang>/replace both work)",
  },
  {
    test: /^localization\//,
    rule: "First wins",
    object: null,
    encoding: "bom",
    detail:
      "Localisation keys: the first definition loaded wins, except in a folder named replace, where the later one wins. Files must end in _l_<language>.yml, start with l_<language>: and be UTF-8 with BOM.",
    source: "tiger data/localization.rs handle_file; wiki Localization",
  },
  {
    test: /^gui\//,
    rule: "First wins",
    object: null,
    encoding: "optional",
    detail:
      "GUI types and templates: the earlier definition wins (first in, only served).",
    source: "tiger data/gui.rs; wiki Modding (FIOS)",
  },
  {
    test: /^common\/on_action\//,
    rule: "Combined",
    object: null,
    encoding: "bom",
    detail:
      "on_actions: every definition of a name is kept. Their events and on_actions lists all fire, but only the first trigger and the first effect count. Adding a copy would fire its events twice.",
    source:
      "tiger data/on_actions.rs (in-game test 1.20.1.2); wiki Modding (appended lists)",
  },
  {
    test: /^common\/defines\//,
    rule: "Last wins",
    object: "defines",
    encoding: "bom",
    detail:
      "Defines: each NAMESPACE.KEY is set by the last file that sets it; other keys in that file are untouched.",
    source: "tiger data/defines.rs load_item",
  },
  {
    // Nested title definitions and their de jure tree: never re-declared.
    test: /^common\/landed_titles\//,
    rule: "Last wins",
    object: null,
    encoding: "bom",
    detail:
      "Landed titles nest the de jure tree. A second copy of a title redefines it and every title inside it.",
    source: "tiger ck3/data/titles.rs",
  },
  {
    // Top-level keys are gene categories, which several files extend.
    test: /^common\/genes\//,
    rule: "Last wins",
    object: null,
    encoding: "bom",
    detail:
      "Genes: top-level keys are gene categories that many files share, so they are not single objects.",
    source: "tiger data/genes.rs",
  },
  {
    test: /^events\//,
    rule: "Last wins",
    object: "last",
    namespace: true,
    encoding: "bom",
    detail:
      "Events: the later definition of an ID replaces the earlier one, and the game logs an error. A file must declare the namespace of its events.",
    source: "tiger v1.19.0 data/events.rs load_event",
    since: {
      "1.20":
        "From CK3 1.20, a definition with a higher id_override_priority wins instead.",
    },
  },
  {
    test: /^history\/characters\//,
    rule: "Duplicate",
    object: null,
    encoding: "bom",
    detail:
      "Characters: in CK3 1.19 a second definition of an ID creates a second character with the same ID (an error), it does not replace the first.",
    source:
      "tiger v1.19.0 ck3/data/characters.rs load_item (duplicate character id)",
    since: {
      "1.20":
        "From CK3 1.20, definitions with a different history_override_priority override each other.",
    },
  },
  {
    test: /^history\/(titles|provinces)\//,
    rule: "Appended",
    object: null,
    encoding: "detect",
    detail:
      "Title and province history: every block for one title or province is added together, so a copy adds its dated entries twice.",
    source:
      "tiger ck3/data/title_history.rs and prov_history.rs (block.append)",
  },
  {
    test: /^history\/cultures\//,
    rule: "Whole file",
    object: null,
    encoding: "detect",
    detail: "Culture history: each file is one item named after the file.",
    source: "tiger ck3/data/culture_history.rs (LoadAsFile::Yes)",
  },
  {
    test: /^history\//,
    rule: "Last wins",
    object: null,
    encoding: "bom",
    detail: "History: see the folder's own rule.",
    source: "tiger ck3/data",
  },
  {
    test: /^common\/(court_scene|map_environment|situation_history|struggle\/history)/,
    rule: "Whole file",
    object: null,
    encoding: "optional",
    detail: "Each file is one item named after the file.",
    source: "tiger ck3/data (LoadAsFile::Yes)",
  },
  {
    test: /^common\/(named_colors|coat_of_arms\/template_lists|bookmark_portraits)\//,
    rule: "Last wins",
    object: null,
    encoding: "optional",
    detail:
      "Shared top-level blocks or optional BOM: not treated as single objects.",
    source: "tiger data/colors.rs, data/coa.rs, ck3/data/bookmarks.rs",
  },
  {
    test: /^common\//,
    rule: "Last wins",
    object: "last",
    encoding: "bom",
    detail:
      "Database objects: a later definition with the same name replaces the earlier one and is logged in database_conflicts.log. Sub-folders of common/ are loaded too.",
    source: "tiger db.rs add_inner; item.rs recursive (ck3 common/)",
  },
];
function precedence(path, version) {
  let r = RULES.find((r) => r.test.test(String(path).toLowerCase())) || {
    rule: "Unknown",
    object: null,
    encoding: "optional",
    detail: "No documented object rule for this folder.",
    source: null,
  };
  // Version-gated behaviour: only apply what the game version has.
  if (r.since && atLeast(version, 1, 20))
    return { ...r, rule: "Priority", object: null, detail: r.since["1.20"] };
  return r;
}
// replace_path hides that one folder of the game and of earlier mods, but not
// the folders below it [tiger modfile.rs: "replace_path only replaces the
// specific directory, not any directories below it"].
function replaces(replacePaths, file) {
  let dir = p.dirname(String(file).toLowerCase());
  return (replacePaths || []).some(
    (r) => String(r).toLowerCase().replace(/\/+$/, "") === dir,
  );
}
// Load order of two relative paths: component by component, by code unit
// (ASCII order) [tiger fileset.rs: files.sort() on PathBuf].
function compareLoad(a, b) {
  let x = String(a).split("/"),
    y = String(b).split("/");
  for (let i = 0; i < Math.min(x.length, y.length); i++)
    if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return x.length - y.length;
}
// Localisation file name and language [tiger data/localization.rs
// get_file_lang, load_file; wiki Localization].
function locLang(path) {
  let name = p.basename(String(path));
  let m = name.match(/_l_([a-z_]+)\.yml$/);
  return m && LANGS.includes(m[1]) ? m[1] : null;
}
// The language folder a loc file sits in, if any.
function locFolder(path) {
  let parts = String(path).split("/");
  return parts.slice(1, -1).find((x) => LANGS.includes(x)) || null;
}
module.exports = {
  RULES,
  LANGS,
  PREFIXES,
  precedence,
  replaces,
  compareLoad,
  locLang,
  locFolder,
  atLeast,
};
