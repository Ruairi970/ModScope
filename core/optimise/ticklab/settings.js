// Tick Lab settings cards (For information). Reads pdx_settings.txt only to show
// the current value of save and map settings whose names it finds; it never
// writes the file. Setting names are matched loosely and shown as found, so a
// card never claims a key that is not in the user's own file.
const fs = require("fs"),
  p = require("path");

const MAX = 4 * 1024 * 1024;
const WANT = {
  autosave: /auto_?save/i,
  compress: /compress/i,
  mapTable: /map_?table|table_?map/i,
};

// { file, found, keys: { autosave: [{ key, values }], ... } }
function readSettings(userDir) {
  const out = { file: null, found: false, keys: {} };
  if (!userDir) return out;
  out.file = p.join(userDir, "pdx_settings.txt");
  let text;
  try {
    const st = fs.lstatSync(out.file);
    if (!st.isFile() || st.size > MAX) return out;
    text = fs.readFileSync(out.file, "latin1");
  } catch {
    return out;
  }
  out.found = true;
  // Innermost `"key"={ ... }` blocks: the setting name and its fields.
  for (const m of text.matchAll(/"([^"\n]{1,80})"\s*=\s*\{([^{}]*)\}/g)) {
    for (const [k, re] of Object.entries(WANT)) {
      if (!re.test(m[1])) continue;
      const values = {};
      for (const f of m[2].matchAll(/(\w+)\s*=\s*("[^"]*"|[^\s}]+)/g))
        values[f[1]] = f[2].replace(/^"|"$/g, "");
      (out.keys[k] ||= []).push({ key: m[1], values });
    }
  }
  return out;
}

const show = (list) =>
  (list || []).map(
    (x) =>
      x.key +
      " = " +
      (Object.entries(x.values)
        .map(([k, v]) => k + " " + v)
        .join(", ") || "(no value)"),
  );

function cards(settings, rules) {
  const k = settings.keys,
    where = settings.found
      ? "pdx_settings.txt"
      : "pdx_settings.txt was not found in the game's user folder";
  const out = [
    {
      kind: "autosave",
      tone: "info",
      confidence: "Medium",
      title: "Autosave less often (yearly instead of monthly)",
      why: "Rolling autosaves of a large modded game are written uncompressed (about 252 MB each on the test PC in December 2026, against 67 MB for the compressed exit save). Writing one every month at speed 5 is a likely cause of regular stutters. Change the autosave interval in the game's options, then compare with a Tick Lab benchmark.",
      evidence: k.autosave?.length
        ? show(k.autosave).map((x) => "Found in " + where + ": " + x)
        : [
            "No autosave setting name found in " +
              where +
              ". Use the in-game option.",
          ],
      risk: "Fewer autosaves means more lost play after a crash. Save by hand before risky moments.",
      undo: "Set the interval back in the game's options.",
      ab: "autosave yearly",
    },
    {
      kind: "compress",
      tone: "info",
      confidence: "Low",
      title: "Compressed saves",
      why: "Compressed saves are smaller and faster to write to a slow disk, but take more CPU time to pack. Whether that is faster depends on the PC: measure it with a benchmark before keeping it.",
      evidence: k.compress?.length
        ? show(k.compress).map((x) => "Found in " + where + ": " + x)
        : ["No save compression setting name found in " + where + "."],
      risk: "None to the campaign.",
      undo: "Switch the option back in the game's options.",
    },
    {
      kind: "map-table",
      tone: "info",
      confidence: "Low",
      title: "Turn the map table off",
      why: "CK3 1.19 can show the map on a 3D table. Turning it off saves drawing work. It does not change simulation speed at speed 5, but frees frame time on a busy PC.",
      evidence: k.mapTable?.length
        ? show(k.mapTable).map((x) => "Found in " + where + ": " + x)
        : ["No map table setting name found in " + where + "."],
      risk: "Cosmetic only.",
      undo: "Turn it back on in the game's options.",
    },
    {
      kind: "speed",
      tone: "info",
      confidence: "High",
      title: "Play the late game at speed 4",
      why: "Speed 4 gives each day a fixed time budget (0.2 s); speed 5 runs as fast as the simulation allows. When a day takes longer than the budget both speeds feel the same, and speed 4 is smoother because the interface gets its share of time.",
      evidence: [
        "AGOT copies the vanilla game speed defines (checked December 2026).",
      ],
      risk: "None.",
      undo: "Choose another speed.",
    },
  ];
  if (rules?.length)
    out.push({
      kind: "game-rules",
      tone: "info",
      confidence: "Low",
      title: "Game rules that may change population",
      why: "These game rules have names that suggest they change how many characters are born or live. More characters means more work every tick. They are listed as found; ModScope does not know what each option does. Read the rule's description in the game's setup screen.",
      evidence: rules.map(
        (r) =>
          r.name +
          " · " +
          r.modName +
          " · " +
          r.file +
          ":" +
          r.line +
          (r.options.length ? " · options: " + r.options.join(", ") : "") +
          (r.default ? " · default " + r.default : ""),
      ),
      risk: "Game rules are fixed when a campaign starts. Changing them needs a new game.",
      undo: "Choose the default option in a new game.",
    });
  return out;
}

module.exports = { readSettings, cards };
