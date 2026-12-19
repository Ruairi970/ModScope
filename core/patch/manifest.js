// The patch manifest (modscope-patch.json) records every input ModScope read and
// every file it wrote, with SHA-256. It drives staleness checks and safe removal.
const fs = require("fs"),
  p = require("path");
const { sha, hashFile, walk, rel, safeRel } = require("./util");
const NAME = "modscope-patch.json";

function read(dir) {
  let file = p.join(dir, NAME);
  let s = fs.lstatSync(file);
  if (!s.isFile() || s.size > 16777216) throw Error("Invalid patch manifest");
  let m = JSON.parse(fs.readFileSync(file, "utf8"));
  if (
    m?.tool !== "ModScope" ||
    m.kind !== "compatibility-patch" ||
    !Array.isArray(m.files)
  )
    throw Error("Not a ModScope compatibility patch: " + dir);
  for (let f of m.files) safeRel(f.path);
  return m;
}
// Files in the folder that are not exactly what ModScope wrote.
function differences(dir, m) {
  let want = new Map(m.files.map((f) => [f.path, f.h])),
    out = [];
  for (let [f] of walk(dir)) {
    let r = rel(dir, f);
    if (r === NAME) continue;
    if (!want.has(r)) out.push({ path: r, problem: "Added after the build" });
    else if (hashFile(f) !== want.get(r))
      out.push({ path: r, problem: "Edited after the build" });
    want.delete(r);
  }
  for (let r of want.keys()) out.push({ path: r, problem: "Missing" });
  return out;
}
// Is the patch still built from the mods that are installed now?
function status(dir, s) {
  let m = read(dir),
    reasons = [];
  for (let x of differences(dir, m)) reasons.push(x.path + ": " + x.problem);
  let edited = reasons.length;
  if (s && String(s.gameId) !== String(m.gameId))
    reasons.push("Built for another game");
  for (let input of m.inputs) {
    let mod =
      s?.mods?.find((x) => x.id === input.id && !x.missing) ||
      s?.mods?.find((x) => x.path === input.path && !x.missing);
    if (s && !mod) {
      reasons.push(input.name + " is no longer installed");
      continue;
    }
    if (s && mod.enabled === false) reasons.push(input.name + " is disabled");
    for (let f of input.files) {
      let now;
      try {
        now = hashFile(f.file);
      } catch {
        now = null;
      }
      if (now !== f.h)
        reasons.push(
          input.name + " changed " + f.rel + (now ? "" : " (removed)"),
        );
    }
  }
  if (m.base)
    for (let f of m.base) {
      let now;
      try {
        now = hashFile(f.file);
      } catch {
        now = null;
      }
      if (now !== f.h) reasons.push("Game file changed: " + f.rel);
    }
  return {
    dir,
    created: m.created,
    game: m.game,
    operations: m.operations.length,
    state: edited ? "Edited" : reasons.length ? "Stale" : "Current",
    reasons,
    manifest: m,
  };
}
// Delete only what ModScope wrote, and only if nothing was changed by hand.
function remove(dir, g) {
  require("./util").removable(dir, g);
  dir = fs.realpathSync(dir);
  let m = read(dir),
    diff = differences(dir, m);
  if (diff.length)
    throw Error(
      "Patch folder was changed after the build, so ModScope will not delete it. Remove it yourself after checking: " +
        diff.map((x) => x.path + " (" + x.problem + ")").join(", "),
    );
  let dirs = new Set();
  for (let f of m.files) {
    let file = p.join(dir, ...f.path.split("/"));
    fs.unlinkSync(file);
    for (
      let d = p.dirname(file);
      d !== dir && d.startsWith(dir);
      d = p.dirname(d)
    )
      dirs.add(d);
  }
  fs.unlinkSync(p.join(dir, NAME));
  for (let d of [...dirs].sort((a, b) => b.length - a.length)) fs.rmdirSync(d);
  fs.rmdirSync(dir);
  // Remove the staging folder ModScope created around it, if now empty.
  let parent = p.dirname(dir),
    removed = [dir];
  if (/^ModScope-Patch-/.test(p.basename(parent))) {
    for (let x of fs.readdirSync(parent)) {
      let f = p.join(parent, x);
      if (
        m.launcher === x &&
        fs.lstatSync(f).isFile() &&
        hashFile(f) === m.launcherHash
      ) {
        fs.unlinkSync(f);
        removed.push(f);
      }
    }
    if (!fs.readdirSync(parent).length) {
      fs.rmdirSync(parent);
      removed.push(parent);
    }
  }
  return { removed };
}
module.exports = { NAME, read, status, remove, differences };
