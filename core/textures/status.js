// Is a lean mod still built from the textures that win the load order now?
// Read-only: stats and hashes files, never writes.
const fs = require("fs"),
  p = require("path");
const { hashFile } = require("../patch/util");
const { inventory, ordered } = require("./inventory");
const manifest = require("./manifest");

const short = (v) => String(v || "").match(/^\d+\.\d+/)?.[0] || "";
const same = (a, b) => {
  try {
    return fs.realpathSync(a) === fs.realpathSync(b);
  } catch {
    return p.resolve(a) === p.resolve(b);
  }
};
function one(dir, s, now) {
  let m = manifest.read(dir),
    reasons = [],
    edited = manifest.differences(dir, m);
  for (let x of edited.slice(0, 50)) reasons.push(x.path + ": " + x.problem);
  if (
    short(s?.version) &&
    short(m.gameVersion) &&
    short(s.version) !== short(m.gameVersion)
  )
    reasons.push(
      "Game version changed from " + m.gameVersion + " to " + s.version,
    );
  let changed = [],
    lost = [];
  for (let f of m.files) {
    if (f.op === "descriptor") continue;
    let st;
    try {
      st = fs.statSync(f.sourcePath);
    } catch {
      changed.push(f.path + ": source file was removed");
      continue;
    }
    if (
      (st.size !== f.sourceBytes || Math.round(st.mtimeMs) !== f.sourceMtime) &&
      hashFile(f.sourcePath) !== f.sourceSha
    )
      changed.push(f.path + ": source changed");
    if (now) {
      let w = now.get(f.path.toLowerCase());
      if (!w)
        lost.push(
          f.path +
            ": no enabled mod ships it now (source disabled, removed or hidden)",
        );
      else if (!same(w.modPath, f.sourceMod))
        lost.push(f.path + ": " + w.name + " now wins this path");
    }
  }
  reasons.push(...changed.slice(0, 100), ...lost.slice(0, 100));
  if (changed.length > 100)
    reasons.push("… and " + (changed.length - 100) + " more changed sources");
  if (lost.length > 100)
    reasons.push(
      "… and " + (lost.length - 100) + " more paths won by another mod",
    );
  // Must load last: any enabled mod after it that ships one of its paths.
  let mine = s?.mods
    ?.map((x, i) => ({ x, i }))
    .find(({ x }) => x.path && same(x.path, dir));
  let installed = !!mine,
    enabled = mine?.x.enabled === true;
  if (enabled && now?.after) {
    let paths = new Set(m.files.map((f) => f.path.toLowerCase()));
    let later = now.after(mine.x.pos, paths);
    if (later.length)
      reasons.push(
        "Lean textures is not last in the load order: " +
          later.slice(0, 5).join(", ") +
          " load after it and ship the same textures. Move it to the bottom.",
      );
  }
  let textures = m.files.filter((f) => f.op !== "descriptor");
  return {
    dir,
    created: m.created,
    gameVersion: m.gameVersion,
    settings: m.settings,
    files: textures.length,
    saved: textures.reduce(
      (n, f) => n + ((f.gpuBefore || 0) - (f.gpuAfter || 0)),
      0,
    ),
    launcher: m.launcher?.file || null,
    installed,
    enabled,
    state: edited.length ? "Edited" : reasons.length ? "Stale" : "Current",
    reasons,
  };
}
// Lean mods ModScope can see: installed copies the scan found, plus folders the
// user built earlier (passed by the UI).
function status(s, dirs = [], progress = () => {}) {
  let found = [];
  for (let m of s?.mods || [])
    if (
      m.path &&
      !m.missing &&
      fs.existsSync(p.join(m.path, manifest.NAME)) &&
      !found.some((d) => same(d, m.path))
    )
      found.push(m.path);
  for (let d of dirs)
    if (
      typeof d === "string" &&
      fs.existsSync(p.join(d, manifest.NAME)) &&
      !found.some((x) => same(x, d))
    )
      found.push(d);
  if (!found.length) return [];
  let now = null;
  try {
    let inv = inventory(s, progress, { headers: false });
    now = new Map(
      inv.winners.map((w) => [
        w.path,
        { modPath: s.mods[w.mod].path, name: s.mods[w.mod].name },
      ]),
    );
    // Enabled mods loading after position `pos` that ship any of `paths`.
    let { list } = ordered(s);
    now.after = (pos, paths) => {
      let names = [];
      for (let w of inv.winners) {
        let m = s.mods[w.mod];
        if (m.pos > pos && paths.has(w.path) && !names.includes(m.name))
          names.push(m.name);
      }
      return names;
    };
    now.list = list;
  } catch (e) {
    progress({ name: "Load order unknown: " + e.message, count: 0 });
  }
  return found.map((dir) => {
    try {
      return one(dir, s, now);
    } catch (e) {
      return { dir, state: "Unreadable", reasons: [e.message] };
    }
  });
}
module.exports = { status };
