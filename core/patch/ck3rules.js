// Crusader Kings III override rules the Patch Builder relies on. Each rule names
// its source so it can be checked again when the game changes.
//   [tiger] ck3-tiger validator (github.com/amtep/tiger), which models the game's
//           loader and records in-game tests in its comments.
//   [pdx]   Paradox forum and CK3 modding wiki guidance.
// Files: a mod file at the same relative path replaces every earlier copy,
// including the game's own [tiger fileset.rs, pdx]. Files in one folder load in
// lexical order of their names, across the game and every mod [tiger fileset.rs].
const p = require("path").posix;

const RULES = [
  {
    test: /^localization\//,
    rule: "First wins",
    detail:
      "Localisation keys: the first definition loaded wins, except in a folder named replace, where the later one wins.",
    source: "tiger data/localization.rs",
  },
  {
    test: /^gui\//,
    rule: "First wins",
    detail: "GUI types and templates: the earlier definition wins.",
    source: "tiger data/gui.rs",
  },
  {
    test: /^common\/on_action\//,
    rule: "Combined",
    detail:
      "on_actions: every definition of a name is kept. Their events and on_actions lists all fire, but only the first trigger and the first effect count.",
    source: "tiger data/on_actions.rs (in-game test 1.20.1.2)",
  },
  {
    test: /^events\//,
    rule: "Last wins",
    detail:
      "Events: the later definition of an ID wins unless one sets a higher id_override_priority.",
    source: "tiger data/events.rs",
  },
  {
    test: /^history\/characters\//,
    rule: "Last wins",
    detail:
      "Characters: the later definition wins unless one sets a higher history_override_priority.",
    source: "tiger ck3/data/characters.rs",
  },
  {
    test: /^common\//,
    rule: "Last wins",
    detail:
      "Database objects: a later definition with the same name replaces the earlier one and is logged as a duplicate.",
    source: "tiger db.rs",
  },
];
function precedence(path) {
  return (
    RULES.find((r) => r.test.test(path)) || {
      rule: "Unknown",
      detail: "No documented object rule for this folder.",
      source: null,
    }
  );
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
module.exports = { RULES, precedence, replaces };
