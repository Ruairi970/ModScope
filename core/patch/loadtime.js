// Load-time work for CK3 patches. Only additive, reversible outputs live here:
// everything is a file inside the patch mod, so disabling the patch undoes it.
//
// What the research says costs load time (see docs/Patch-Builder.md):
//   - database parsing dominates threaded loading, and opening many small files
//     is slow on Windows (Paradox, "Anatomy of a game startup");
//   - antivirus scanning of each file, large save folders, and mods that are
//     installed but unused (Paradox forum reports, unverified by Paradox);
//   - error.log spam from mods (community reports).
// A patch mod cannot stop another mod's file from loading except by shipping a
// file at the same path. The one case where that is provably harmless is a file
// whose every definition is also defined, identically, by a file that keeps
// loading. Hiding it skips parsing those definitions and the duplicate entries
// they add to database_conflicts.log. Offered as Assisted, never pre-selected:
// the gain is small and only measurable in game.
const fs = require("fs"),
  p = require("path");
const ck3 = require("./ck3");
const { replaces } = require("./ck3rules");

// Folders whose objects combine or are file-scoped, so a duplicate is not inert.
const SKIP = /^common\/(on_action|defines|scripted_guis|script_values)\//;
const MAX = 1048576;

function readable(file) {
  try {
    let st = fs.statSync(file);
    if (!st.isFile() || st.size > MAX) return null;
    return fs.readFileSync(file, "utf8");
  } catch {
    return null;
  }
}
// The enabled mod copy of `path` the game reads now, or null.
function winner(s, path) {
  let best = null;
  let mods = s.mods
    .map((m, i) => ({ m, i }))
    .filter(({ m }) => m.enabled === true && m.pos && !m.missing && m.path)
    .sort((a, b) => a.m.pos - b.m.pos);
  for (let { m, i } of mods) {
    // A later replace_path on this folder hides earlier copies.
    if (replaces(m.replace, path)) best = null;
    let f = p.join(m.path, ...path.split("/"));
    if (fs.existsSync(f)) best = { i, file: f };
  }
  return best;
}
function parse(file, path) {
  let text = readable(file);
  if (text == null || text.includes("@")) return null;
  try {
    let e = ck3.entries(path, text, file);
    return e.kind === "script"
      ? { map: e.map, bytes: Buffer.byteLength(text) }
      : null;
  } catch {
    return null;
  }
}
// Files every one of whose definitions an identical copy elsewhere keeps.
function duplicates(s, taken, input) {
  let groups = new Map();
  for (let f of s.findings || []) {
    if (f.category !== "Definitions" || !/^Matching /.test(f.title)) continue;
    let rows = (f.details || []).filter(
      (d) => d.i != null && d.file && !String(d.file).includes("!"),
    );
    for (let d of rows) {
      let path = String(d.file).toLowerCase();
      if (!/^common\/.+\.txt$/.test(path) || SKIP.test(path)) continue;
      let k = d.i + "|" + path;
      if (!groups.has(k)) groups.set(k, { i: d.i, path, others: new Set() });
      for (let o of rows)
        if (String(o.file).toLowerCase() !== path)
          groups.get(k).others.add(o.i + "|" + String(o.file).toLowerCase());
    }
  }
  let hidden = new Set(),
    ops = [],
    cache = new Map();
  const load = (i, path) => {
    let k = i + "|" + path;
    if (!cache.has(k)) {
      let w = winner(s, path);
      cache.set(k, w && w.i === i ? { ...w, ...parse(w.file, path) } : null);
    }
    return cache.get(k);
  };
  for (let g of [...groups.values()].sort((a, b) =>
    a.path.localeCompare(b.path),
  )) {
    if (taken.has(g.path) || hidden.has(g.path)) continue;
    let mine = load(g.i, g.path);
    if (!mine?.map?.size) continue;
    let keep = [...g.others]
      .map((k) => k.split("|"))
      .filter(([, path]) => !hidden.has(path) && !taken.has(path))
      .map(([i, path]) => ({ i: +i, path, x: load(+i, path) }))
      .filter((o) => o.x?.map);
    let survivors = new Map();
    for (let [key, v] of mine.map) {
      let o = keep.find((o) => o.x.map.get(key)?.norm === v.norm);
      if (!o) {
        survivors = null;
        break;
      }
      survivors.set(o.path, o);
    }
    if (!survivors) continue;
    hidden.add(g.path);
    let m = s.mods[g.i],
      kept = [...survivors.values()];
    ops.push({
      kind: "ck3.hide",
      target: "hide/" + g.path,
      title: g.path + " (exact duplicate)",
      out: g.path,
      inputs: [
        input(s, g.i, mine.file),
        ...kept.map((o) => input(s, o.i, o.x.file)),
      ],
      base: null,
      entries: [],
      hide: {
        keys: [...mine.map.keys()],
        bytes: mine.bytes,
        survivors: kept.map((o) => o.path),
      },
      warnings: [
        "Load-time gain is small and can only be measured in game. Objects may list in a different order in game menus.",
      ],
      tier: "Assisted",
      meta: {},
      reason:
        "Every one of the " +
        mine.map.size +
        " definitions in " +
        m.name +
        "'s copy is defined identically in " +
        kept.map((o) => o.path).join(", ") +
        ", which keeps loading. An empty file at this path skips " +
        Math.ceil(mine.bytes / 1024) +
        " KB of duplicate parsing and its database_conflicts.log entries.",
    });
  }
  return ops;
}
// Render the file that hides a duplicate copy.
function hideText(op) {
  return (
    "\uFEFF# Generated by ModScope Patch Builder. Every definition from this path is\n" +
    "# defined identically in: " +
    op.hide.survivors.join(", ") +
    "\n# Remove the patch mod to load the original copy again.\n"
  );
}
// After a build: every hidden definition is still defined identically by a
// file that loads. Recomputed from disk, not from the plan.
function stillDefined(s, op) {
  let lost = [];
  for (let key of op.hide.keys) {
    let src = parse(op.inputs[0].file, op.out)?.map.get(key);
    let ok = op.hide.survivors.some((path) => {
      let w = winner(s, path);
      return w && parse(w.file, path)?.map.get(key)?.norm === src?.norm;
    });
    if (!src || !ok) lost.push(key);
  }
  return lost;
}
// Reversible, read-only suggestions outside the patch mod.
function notes(s) {
  let out = [];
  let dir = s.userDir?.path && p.join(s.userDir.path, "save games");
  try {
    let n = dir
      ? fs.readdirSync(dir).filter((f) => f.endsWith(".ck3")).length
      : 0;
    if (n > 50)
      out.push({
        title: n + " saves in the save games folder",
        detail:
          "Players report faster starts after moving old saves, especially from other playsets, out of this folder. Moving them back undoes it.",
        basis: "Paradox forum reports, not confirmed by Paradox",
      });
  } catch {}
  return out;
}
module.exports = { duplicates, hideText, stillDefined, notes, winner, SKIP };
