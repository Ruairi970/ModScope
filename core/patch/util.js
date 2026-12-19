// Shared helpers for the Patch Builder. Everything here either reads or writes
// inside a folder that ModScope created itself. Never pass a mod or game path
// to a writing helper.
const fs = require("fs"),
  p = require("path"),
  crypto = require("crypto");

const sha = (x) => crypto.createHash("sha256").update(x).digest("hex");
function hashFile(f) {
  return sha(fs.readFileSync(f));
}
// Deterministic file walk that skips links, like the scan does.
function* walk(root, depth = 0) {
  if (depth > 80) throw Error("Folder depth limit " + root);
  let s = fs.lstatSync(root);
  if (s.isSymbolicLink()) return;
  if (s.isFile()) yield [root, s];
  else if (s.isDirectory())
    for (let f of fs.readdirSync(root).sort())
      yield* walk(p.join(root, f), depth + 1);
}
const rel = (root, f) => p.relative(root, f).split(p.sep).join("/");
// Cheap tamper evidence for a whole mod: relative path, size and mtime of every
// file. Any write, delete or rename changes it. Used before and after a build.
function snapshot(root) {
  let h = crypto.createHash("sha256"),
    count = 0;
  try {
    for (let [f, s] of walk(root)) {
      h.update(JSON.stringify([rel(root, f), s.size, s.mtimeMs]));
      count++;
    }
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
    return { digest: "missing", count: 0 };
  }
  return { digest: h.digest("hex"), count };
}
// Relative output paths are produced by ModScope, but check them anyway.
function safeRel(x) {
  if (
    typeof x !== "string" ||
    !x ||
    x.includes("\\") ||
    x.includes(":") ||
    x.includes("\0") ||
    x.split("/").some((s) => ["", ".", ".."].includes(s) || /[. ]$/.test(s))
  )
    throw Error("Unsafe path " + x);
  return x;
}
function within(parent, child) {
  let r = p.relative(parent, child);
  return (
    r === "" || (!r.startsWith(".." + p.sep) && r !== ".." && !p.isAbsolute(r))
  );
}
function real(x) {
  try {
    return fs.realpathSync.native(x);
  } catch {
    return p.resolve(x);
  }
}
// Does this folder hold a manifest that ModScope wrote (lean mod or patch)?
function built(dir) {
  for (let [name, kind] of [
    ["modscope-lean.json", "lean-textures"],
    ["modscope-patch.json", "compatibility-patch"],
  ])
    try {
      let file = p.join(dir, name),
        st = fs.lstatSync(file);
      if (!st.isFile() || st.size > 64 * 1024 * 1024) continue;
      let m = JSON.parse(fs.readFileSync(file, "utf8"));
      if (m?.tool === "ModScope" && m.kind === kind) return true;
    } catch {}
  return false;
}
const key = (x) => (process.platform === "win32" ? x.toLowerCase() : x);
// Refuse to stage a patch inside any mod, any folder that holds mods, the game,
// or the launcher's user folder. The patch is always written to a new folder.
function guard(parent, s, g) {
  if (typeof parent !== "string" || !p.isAbsolute(parent))
    throw Error("Choose a destination folder.");
  let root = key(real(parent)),
    blocked = [];
  for (let m of s.mods || [])
    if (m.path && !m.missing)
      // A folder ModScope built itself (lean mod or patch) still blocks writing
      // inside it, but not beside it, so Rebuild works after it was scanned.
      blocked.push(m.path, ...(built(m.path) ? [] : [p.dirname(m.path)]));
  blocked.push(g?.dir, s.dir, s.vanilla, s.userDir?.path, g?.user);
  for (let b of blocked.filter(Boolean))
    if (within(key(real(b)), root))
      throw Error(
        "Choose a destination outside your mods, game and launcher folders. ModScope never writes there: " +
          b,
      );
  return real(parent);
}
// Refuse to delete a built folder that sits inside a Steam library (Workshop or
// game folders) or the game's own folder: a copy there is not ModScope's to remove.
function removable(dir, g = {}) {
  let at = key(real(dir));
  let parts = at.split(/[\\/]+/).map((x) => x.toLowerCase());
  if (parts.includes("steamapps"))
    throw Error(
      "This folder is inside a Steam library, so ModScope will not delete it: " +
        dir,
    );
  for (let b of [g.dir, g.lib].filter(Boolean))
    if (within(key(real(b)), at))
      throw Error(
        "This folder is inside the game's folders, so ModScope will not delete it: " +
          dir,
      );
  return dir;
}
module.exports = {
  sha,
  hashFile,
  walk,
  rel,
  snapshot,
  safeRel,
  within,
  guard,
  removable,
};
// Scan paths are lowercased. Find the real file on case-sensitive systems
// without ever leaving the mod folder.
function resolveCase(root, relPath) {
  let cur = root;
  for (let part of safeRel(relPath).split("/")) {
    let exact = p.join(cur, part);
    if (fs.existsSync(exact)) {
      cur = exact;
      continue;
    }
    let hit = fs
      .readdirSync(cur)
      .filter((x) => x.toLowerCase() === part.toLowerCase());
    if (hit.length !== 1)
      throw Error("Cannot locate " + relPath + " in " + root);
    cur = p.join(cur, hit[0]);
  }
  return cur;
}
const xmlEsc = (x) =>
  String(x)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
module.exports.resolveCase = resolveCase;
module.exports.xmlEsc = xmlEsc;
