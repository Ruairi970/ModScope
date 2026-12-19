// The lean mod's manifest (modscope-lean.json) records every source texture
// ModScope read and every file it wrote, with SHA-256. It drives staleness checks
// and safe removal. Mirrors core/patch/manifest.js.
const fs = require("fs"),
  p = require("path");
const { hashFile, walk, rel, safeRel } = require("../patch/util");
const NAME = "modscope-lean.json";
const KIND = "lean-textures";
const MAX = 64 * 1024 * 1024;

function read(dir) {
  let file = p.join(dir, NAME);
  let s = fs.lstatSync(file);
  if (!s.isFile() || s.size > MAX)
    throw Error("Invalid lean textures manifest");
  let m = JSON.parse(fs.readFileSync(file, "utf8"));
  if (
    m?.tool !== "ModScope" ||
    m.kind !== KIND ||
    !Array.isArray(m.files) ||
    typeof m.settings !== "object"
  )
    throw Error("Not a ModScope Lean Textures mod: " + dir);
  for (let f of m.files) {
    safeRel(f.path);
    if (!/^[0-9a-f]{64}$/.test(f.outSha)) throw Error("Invalid manifest entry");
  }
  if (
    m.launcher &&
    (typeof m.launcher.file !== "string" || !p.isAbsolute(m.launcher.file))
  )
    throw Error("Invalid manifest launcher entry");
  return m;
}
function write(dir, m) {
  let file = p.join(dir, NAME),
    tmp = file + ".part";
  fs.writeFileSync(tmp, JSON.stringify(m));
  fs.renameSync(tmp, file);
}
// Files in the folder that are not exactly what ModScope wrote. `full` hashes
// every file; otherwise size and modification time decide, and only a file whose
// size or time changed is hashed.
function differences(dir, m, { full = false } = {}) {
  let want = new Map(m.files.map((f) => [f.path, f])),
    out = [];
  for (let [f, st] of walk(dir)) {
    let r = rel(dir, f);
    if (r === NAME) continue;
    let e = want.get(r);
    if (!e) out.push({ path: r, problem: "Added after the build" });
    else if (
      (full ||
        st.size !== e.outBytes ||
        Math.round(st.mtimeMs) !== e.outMtime) &&
      hashFile(f) !== e.outSha
    )
      out.push({ path: r, problem: "Edited after the build" });
    want.delete(r);
  }
  for (let r of want.keys()) out.push({ path: r, problem: "Missing" });
  return out;
}
// Delete only files listed in the manifest whose hash still matches. Anything
// else is reported and left in place, and so is the manifest that describes it.
function remove(dir, { launcher = true } = {}) {
  dir = fs.realpathSync(dir);
  let m = read(dir),
    removed = [],
    kept = [],
    dirs = new Set();
  for (let f of m.files) {
    let file = p.join(dir, ...f.path.split("/"));
    let h;
    try {
      h = hashFile(file);
    } catch {
      continue; // already gone
    }
    if (h !== f.outSha) {
      kept.push(f.path + " (edited after the build)");
      continue;
    }
    fs.unlinkSync(file);
    removed.push(file);
    for (
      let d = p.dirname(file);
      d !== dir && d.startsWith(dir);
      d = p.dirname(d)
    )
      dirs.add(d);
  }
  let listed = new Set(m.files.map((f) => f.path));
  for (let [f] of walk(dir)) {
    let r = rel(dir, f);
    if (r !== NAME && !listed.has(r))
      kept.push(r + " (not written by ModScope)");
  }
  if (launcher && m.launcher) {
    let h = null;
    try {
      h = hashFile(m.launcher.file);
    } catch {}
    if (h === m.launcher.sha) {
      fs.unlinkSync(m.launcher.file);
      removed.push(m.launcher.file);
    } else if (h) kept.push(m.launcher.file + " (changed after the build)");
  }
  for (let d of [...dirs].sort((a, b) => b.length - a.length))
    try {
      fs.rmdirSync(d);
    } catch {}
  if (!kept.length) {
    fs.unlinkSync(p.join(dir, NAME));
    fs.rmdirSync(dir);
    removed.push(dir);
  }
  return { removed: removed.length, kept, dir };
}
module.exports = { NAME, KIND, read, write, differences, remove };
