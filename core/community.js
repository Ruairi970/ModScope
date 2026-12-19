// Community rules: shared load-order and compatibility knowledge kept as data,
// not code, the way LOOT masterlists and RimSort's community rules work.
//
// Three layers feed the dependency graph (core/graph.js), lowest first:
//   1. Built-in sourced rules shipped with ModScope (core/rules/<appid>.json).
//   2. Community sources the user added in Settings (a ModScope rules file, a
//      RimSort communityRules.json or a LOOT masterlist.yaml), converted once
//      and cached under <data>/community/<appid>.json.
//   3. The user's own local rules. A local rule about a pair of mods replaces
//      every built-in or community rule about the same pair.
//
// Converters keep only what ModScope can evaluate without guessing: entries
// with LOOT conditions, regular-expression names or file paths are skipped
// and counted, so the user sees how much of a source was used.
const fs = require("fs"),
  p = require("path"),
  sem = require("semver");

const TYPES = [
  "requires",
  "after",
  "before",
  "incompatible",
  "optional",
  "patch",
  "message",
];
const SEVERITY = ["Informational", "Low", "Moderate", "High"];
const LIMIT = 50000;
const str = (x) => ["string", "number"].includes(typeof x) && String(x) !== "";

// One rule's shape, without the contradiction checks that local rules get.
// A message rule needs text and no other mod.
function valid(r) {
  return (
    r &&
    str(r.game) &&
    str(r.mod) &&
    TYPES.includes(r.type) &&
    (r.type === "message"
      ? typeof r.text === "string" &&
        r.text.trim() !== "" &&
        (r.severity == null || SEVERITY.includes(r.severity))
      : str(r.other)) &&
    [r.action, r.source, r.range, r.gameRange, r.otherRange, r.date].every(
      (x) => x == null || typeof x === "string",
    ) &&
    [r.range, r.gameRange, r.otherRange].every((x) => !x || sem.validRange(x))
  );
}
// Keep the valid rules, count the rest. Never throws for bad entries.
function clean(list, game) {
  let rules = [],
    skipped = 0;
  for (let r of Array.isArray(list) ? list : []) {
    if (rules.length >= LIMIT) {
      skipped++;
      continue;
    }
    let x = r && { ...r, game: String(r.game ?? game) };
    if (x && valid(x) && (!game || x.game === String(game))) rules.push(x);
    else skipped++;
  }
  return { rules, skipped };
}

// RimSort communityRules.json: { rules: { packageId: { loadAfter: { id: {} },
// loadBefore, incompatibleWith, loadTop, loadBottom } } }.
function fromRimSort(obj, source) {
  let rules = [],
    skipped = 0;
  for (let [mod, entry] of Object.entries(obj?.rules || {})) {
    if (!entry || typeof entry !== "object") {
      skipped++;
      continue;
    }
    for (let [key, type] of [
      ["loadAfter", "after"],
      ["loadBefore", "before"],
      ["incompatibleWith", "incompatible"],
    ])
      for (let [other, info] of Object.entries(entry[key] || {})) {
        let note = [info?.comment].flat().filter(Boolean).join(" ");
        rules.push({
          game: "294100",
          mod,
          other,
          type,
          source,
          ...(note && { action: note }),
        });
      }
    // Tier placement has no rule type here; keep it as a visible note.
    for (let [key, where] of [
      ["loadTop", "near the top"],
      ["loadBottom", "at the bottom"],
    ])
      if (entry[key]?.value)
        rules.push({
          game: "294100",
          mod,
          type: "message",
          severity: "Informational",
          text:
            "Community rules say this mod should load " +
            where +
            " of the list." +
            ([entry[key].comment].flat().filter(Boolean).length
              ? " " + [entry[key].comment].flat().join(" ")
              : ""),
          source,
        });
  }
  return { rules, skipped };
}

// LOOT masterlist.yaml (CC0 for the official lists). Plugin names are file
// names. Conditions, regular expressions and non-plugin paths are skipped.
const PLUGIN = /^[^/\\]+\.(esp|esm|esl)$/i;
const REGEX = /[\\()[\]|*+?^$]/;
const nameOf = (x) => (typeof x === "string" ? x : x?.name);
function lootText(m) {
  let c = m.content;
  if (Array.isArray(c))
    c = (c.find((x) => !x.lang || /^en/.test(x.lang)) || c[0])?.text;
  if (typeof c !== "string") return "";
  let subs = m.subs || [];
  return c.replace(/\{(\d+)\}/g, (all, n) => subs[n] ?? all);
}
function fromLoot(obj, game, source) {
  let rules = [],
    skipped = 0;
  for (let plugin of obj?.plugins || []) {
    let mod = plugin?.name;
    if (typeof mod !== "string" || REGEX.test(mod) || !PLUGIN.test(mod)) {
      skipped++;
      continue;
    }
    for (let [key, type] of [
      ["after", "after"],
      ["req", "requires"],
      ["inc", "incompatible"],
    ])
      for (let x of plugin[key] || []) {
        let other = nameOf(x);
        if (
          typeof other !== "string" ||
          x?.condition ||
          REGEX.test(other) ||
          !PLUGIN.test(other)
        ) {
          skipped++;
          continue;
        }
        rules.push({
          game,
          mod,
          other,
          type,
          source,
          ...(x?.display && { action: String(x.display) }),
        });
      }
    for (let m of plugin.msg || []) {
      let text = lootText(m);
      if (m.condition || !text) {
        skipped++;
        continue;
      }
      rules.push({
        game,
        mod,
        type: "message",
        severity: { error: "Moderate", warn: "Low" }[m.type] || "Informational",
        text,
        source,
      });
    }
  }
  return { rules, skipped };
}

// Detect the format and convert. `game` is the selected game's Steam ID.
function convert(text, game, source = "Community rules") {
  game = String(game);
  let trimmed = String(text)
    .replace(/^\uFEFF/, "")
    .trimStart();
  if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
    let obj = JSON.parse(trimmed);
    if (Array.isArray(obj)) {
      let out = clean(
        obj.map((r) => ({ source, ...r })),
        game,
      );
      return { kind: "ModScope", ...out };
    }
    if (Array.isArray(obj?.rules) && obj.format === "modscope-rules") {
      let out = clean(
        obj.rules.map((r) => ({ source: obj.name || source, ...r })),
        game,
      );
      return { kind: "ModScope", ...out };
    }
    if (obj?.rules && typeof obj.rules === "object") {
      if (game !== "294100")
        throw Error("RimSort community rules are for RimWorld only.");
      let raw = fromRimSort(obj, source),
        out = clean(raw.rules, game);
      return {
        kind: "RimSort",
        rules: out.rules,
        skipped: raw.skipped + out.skipped,
      };
    }
    throw Error("Unrecognised rules file.");
  }
  let obj = require("yaml").parse(trimmed, { merge: true, maxAliasCount: -1 });
  if (!Array.isArray(obj?.plugins)) throw Error("Unrecognised rules file.");
  if (!["489830", "377160"].includes(game))
    throw Error(
      "LOOT masterlists are for Skyrim Special Edition and Fallout 4.",
    );
  let raw = fromLoot(obj, game, source),
    out = clean(raw.rules, game);
  return {
    kind: "LOOT",
    rules: out.rules,
    skipped: raw.skipped + out.skipped,
  };
}

// Built-in rules for a game, shipped with ModScope.
function builtin(game) {
  let file = p.join(__dirname, "rules", String(game) + ".json");
  if (!fs.existsSync(file)) return [];
  let obj = JSON.parse(fs.readFileSync(file, "utf8"));
  return clean(
    (obj.rules || []).map((r) => ({ source: obj.name, ...r })),
    game,
  ).rules;
}

const store = (dir, game) =>
  p.join(dir, "community", String(game).replace(/\D/g, "") + ".json");
function read(dir, game) {
  try {
    let obj = JSON.parse(fs.readFileSync(store(dir, game), "utf8"));
    return Array.isArray(obj.sources) ? obj : { sources: [] };
  } catch {
    return { sources: [] };
  }
}
function write(dir, game, obj) {
  let file = store(dir, game);
  fs.mkdirSync(p.dirname(file), { recursive: true });
  let tmp = file + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(obj));
  fs.renameSync(tmp, file);
}
// Summaries for Settings, without the rules themselves.
function list(dir, game) {
  return read(dir, game).sources.map(({ rules, ...x }) => ({
    ...x,
    count: rules.length,
  }));
}
// Add or replace one source. `text` is the file's contents.
function add(dir, game, { name, url = "", text }) {
  name = String(name || url || "Community rules")
    .trim()
    .slice(0, 80);
  let out = convert(text, game, name);
  if (!out.rules.length)
    throw Error(
      "No usable rules for this game in that file (" +
        out.skipped +
        " skipped).",
    );
  let obj = read(dir, game);
  obj.sources = obj.sources.filter((x) => x.name !== name);
  obj.sources.push({
    name,
    url,
    kind: out.kind,
    added: new Date().toISOString(),
    skipped: out.skipped,
    rules: out.rules,
  });
  write(dir, game, obj);
  return list(dir, game);
}
function remove(dir, game, name) {
  let obj = read(dir, game);
  obj.sources = obj.sources.filter((x) => x.name !== name);
  write(dir, game, obj);
  return list(dir, game);
}
// Download a source over HTTPS, then add it. Only runs when the user asks.
async function fetchSource(dir, game, { name, url }, fetcher = fetch) {
  if (!/^https:\/\//i.test(url || "")) throw Error("Use an https:// address.");
  let res = await fetcher(url, { redirect: "follow" });
  if (!res.ok) throw Error("Download failed: HTTP " + res.status);
  let text = await res.text();
  if (text.length > 16 * 1024 * 1024) throw Error("File is over 16 MB.");
  return add(dir, game, { name, url, text });
}
// Every community rule for a game, in source order.
function load(dir, game) {
  if (!dir) return [];
  return read(dir, game).sources.flatMap((x) =>
    (x.rules || []).map((r) => ({ ...r, community: true })),
  );
}
// Suggested sources shown in Settings. The user chooses to download them.
const SUGGESTED = {
  1158310: [
    {
      name: "ModScope rules (latest)",
      url: "https://raw.githubusercontent.com/Ruairi970/ModScope/main/core/rules/1158310.json",
      note: "ModScope's own sourced CK3 rules as they are now in the repository, so new rules arrive before the next release.",
    },
  ],
  294100: [
    {
      name: "RimSort community rules",
      url: "https://raw.githubusercontent.com/RimSort/Community-Rules-Database/main/communityRules.json",
      note: "Load order rules collected by the RimSort community.",
    },
  ],
  489830: [
    {
      name: "LOOT masterlist (Skyrim SE)",
      url: "https://raw.githubusercontent.com/loot/skyrimse/v0.26/masterlist.yaml",
      note: "LOOT's CC0 masterlist: requirements, incompatibilities and warnings.",
    },
  ],
  377160: [
    {
      name: "LOOT masterlist (Fallout 4)",
      url: "https://raw.githubusercontent.com/loot/fallout4/v0.26/masterlist.yaml",
      note: "LOOT's CC0 masterlist: requirements, incompatibilities and warnings.",
    },
  ],
};
const suggested = (game) => SUGGESTED[String(game)] || [];

module.exports = {
  TYPES,
  SEVERITY,
  valid,
  clean,
  convert,
  fromRimSort,
  fromLoot,
  builtin,
  list,
  add,
  remove,
  fetchSource,
  load,
  suggested,
};
