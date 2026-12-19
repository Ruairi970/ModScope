// Build the ModScope Lean Textures mod into a new folder the user chose. Files are
// written to a staging folder first, each one verified before it is renamed into
// place; the finished folder replaces the previous build only when every check
// passes. Mod, game and launcher folders are only ever read.
const fs = require("fs"),
  p = require("path"),
  crypto = require("crypto");
const { guard, snapshot, safeRel, hashFile, walk } = require("../patch/util");
const { analyse, chosen, CAPS, CATEGORIES } = require("./plan");
const manifest = require("./manifest");
const { pool } = require("./pool");
const { sha, place } = require("./ops");

const FOLDER = "ModScope-Lean-Textures",
  TITLE = "ModScope Lean Textures",
  STAGING = ".ModScope-Lean-Textures.staging-",
  OLD = ".ModScope-Lean-Textures.old-",
  MARK = "modscope-lean-staging.txt",
  VERSION = "1.0";

const shortVersion = (v) => String(v || "").match(/^\d+\.\d+/)?.[0] || "";
function descriptor(version, path) {
  let v = shortVersion(version);
  return (
    'version="' +
    VERSION +
    '"\nname="' +
    TITLE +
    '"\ntags={\n\t"Graphics"\n}\n' +
    (v ? 'supported_version="' + v + '.*"\n' : "") +
    (path ? 'path="' + path.split(p.sep).join("/") + '"\n' : "")
  );
}
// Leftovers of a cancelled or interrupted build in `parent`. Only folders that
// carry ModScope's staging mark, or an old build with its manifest, are touched.
// A build stopped mid-swap leaves the previous build under its .old- name with no
// live folder: it is put back, not deleted.
function cleanup(parent) {
  let removed = [],
    restored = null;
  let names;
  try {
    names = fs.readdirSync(parent);
  } catch {
    return removed;
  }
  let out = p.join(parent, FOLDER);
  for (let name of names) {
    let dir = p.join(parent, name);
    if (name.startsWith(STAGING) && fs.existsSync(p.join(dir, MARK))) {
      fs.rmSync(dir, { recursive: true, force: true });
      removed.push(dir);
    }
  }
  // A swap that finished but was stopped before its mark was cleared.
  if (
    fs.existsSync(p.join(out, MARK)) &&
    fs.existsSync(p.join(out, manifest.NAME))
  )
    fs.rmSync(p.join(out, MARK), { force: true });
  for (let name of names) {
    let dir = p.join(parent, name);
    if (!name.startsWith(OLD) || !fs.existsSync(p.join(dir, manifest.NAME)))
      continue;
    if (!fs.existsSync(out)) {
      fs.renameSync(dir, out);
      restored = out;
      continue;
    }
    let r = manifest.remove(dir, { launcher: false });
    if (!r.kept.length) removed.push(dir);
  }
  if (restored) removed.restored = restored;
  return removed;
}
const key = (x) => [x.op, x.strip, x.target || ""].join(":");
function freeBytes(dir) {
  // The destination may not exist yet: measure its nearest existing parent.
  while (!fs.existsSync(dir) && p.dirname(dir) !== dir) dir = p.dirname(dir);
  try {
    let s = fs.statfsSync(dir);
    return Number(s.bavail) * Number(s.bsize);
  } catch {
    return Infinity;
  }
}
function link(from, to) {
  fs.mkdirSync(p.dirname(to), { recursive: true });
  try {
    fs.linkSync(from, to);
  } catch {
    fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL);
  }
}
// req: { parent, settings: { cap, categories, mods }, orderHash, rebuild }
async function build(
  s,
  g,
  req,
  { progress = () => {}, threads, texconv } = {},
) {
  let start = Date.now(),
    parent = guard(req.parent, s, g),
    settings = req.settings || {};
  if (!CAPS.includes(settings.cap))
    throw Error("Choose a cap of 4096, 2048 or 1024.");
  for (let k of Object.keys(settings.categories || {}))
    if (!(k in CATEGORIES)) throw Error("Unknown option " + k);
  cleanup(parent);
  let out = p.join(parent, FOLDER),
    old = null;
  if (fs.existsSync(out)) {
    try {
      old = manifest.read(out);
    } catch {
      throw Error(
        "A folder named " +
          FOLDER +
          " already exists in " +
          parent +
          " and was not built by ModScope. Choose another destination.",
      );
    }
    let diff = manifest.differences(out, old);
    if (diff.length)
      throw Error(
        "The existing lean mod was changed after it was built, so ModScope will not replace it: " +
          diff
            .slice(0, 5)
            .map((x) => x.path + " (" + x.problem + ")")
            .join(", "),
      );
  }
  let a = analyse(s, { progress });
  if (!req.rebuild && req.orderHash && req.orderHash !== a.orderHash)
    throw Error(
      "Your load order or mods changed since you planned. Plan again.",
    );
  let cap = settings.cap,
    notes = [],
    picks = [];
  for (let t of a.items) {
    let x = t.at[cap];
    if (!x.op || !chosen({ ...x, modPath: t.modPath }, settings)) continue;
    if (x.op !== "strip" && !texconv) {
      notes.push(t.rel + ": needs texconv (Windows), skipped");
      continue;
    }
    picks.push({ t, x });
  }
  if (!picks.length) throw Error("Nothing is selected to build at this cap.");
  let byPath = new Map((old?.files || []).map((f) => [f.path, f]));
  let need = picks.reduce((n, { t, x }) => {
    let e = byPath.get(t.rel);
    return n + (e && e.key === key(x) ? 0 : x.after + 148);
  }, 0);
  let free = freeBytes(parent);
  if (free < need * 1.1)
    throw Error(
      "Not enough free space: the build needs about " +
        (need / 1024 ** 3).toFixed(2) +
        " GB plus 10%, and " +
        (free / 1024 ** 3).toFixed(2) +
        " GB is free.",
    );
  // Tamper evidence for every source mod, before and after.
  let sources = [...new Set(picks.map(({ t }) => t.modPath))],
    before = new Map(sources.map((m) => [m, snapshot(m).digest]));
  let staging = p.join(parent, STAGING + crypto.randomBytes(4).toString("hex"));
  fs.mkdirSync(staging, { recursive: true });
  fs.writeFileSync(
    p.join(staging, MARK),
    "ModScope Lean Textures build in progress. Safe to delete.\n",
  );
  let workers = null,
    swapped = false;
  try {
    workers = pool(threads, { texconv });
    let done = 0,
      reused = 0,
      written = 0,
      files = [],
      failed = [];
    const tick = () =>
      progress({
        name: "Writing lean textures",
        count: done,
        total: picks.length,
        percent: Math.round((done / picks.length) * 100),
        bytes: written,
      });
    let jobs = picks.map(async ({ t, x }) => {
      let rel = safeRel(t.rel),
        dest = p.join(staging, ...rel.split("/")),
        e = byPath.get(rel);
      try {
        if (
          e &&
          e.key === key(x) &&
          e.sourcePath === t.abs &&
          e.sourceBytes === t.size &&
          e.sourceMtime === Math.round(t.mtime)
        ) {
          // Same source, same settings: reuse the earlier output (incremental rebuild).
          link(p.join(out, ...rel.split("/")), dest);
          let st = fs.statSync(dest);
          files.push({ ...e, outMtime: Math.round(st.mtimeMs) });
          reused++;
        } else {
          let r = await workers.run({
            kind: x.op,
            k: x.strip,
            target: x.target,
            opaqueOnly: x.opaqueOnly,
            fallback: x.fallback,
            dx10: x.dx10,
            src: t.abs,
            rel,
            dest,
            size: t.size,
            mtime: t.mtime,
            modPath: t.modPath,
            floor: 256,
          });
          r.key = key(x);
          r.area = t.area;
          files.push(r);
          written += r.outBytes;
        }
      } catch (err) {
        fs.rmSync(dest + ".part", { force: true });
        fs.rmSync(dest, { force: true });
        failed.push(rel + ": " + err.message);
      }
      done++;
      if (done % 50 === 0 || done === picks.length) tick();
    });
    await Promise.all(jobs);
    await workers.close();
    workers = null;
    if (!files.length)
      throw Error("No texture could be written. " + (failed[0] || ""));
    let text = Buffer.from(descriptor(s.version));
    let dm = place(p.join(staging, "descriptor.mod"), text);
    files.push({
      path: "descriptor.mod",
      op: "descriptor",
      outSha: sha(text),
      outBytes: text.length,
      outMtime: dm,
    });
    files.sort((a, b) => (a.path < b.path ? -1 : 1));
    let m = {
      tool: "ModScope",
      kind: manifest.KIND,
      version: VERSION,
      gameVersion: s.version || "",
      created: new Date().toISOString(),
      settings: {
        cap,
        categories: settings.categories || {},
        mods: settings.mods || {},
      },
      orderHash: a.orderHash,
      launcher: old?.launcher || null,
      files,
    };
    // A rebuild for a newer game version updates the registered .mod too.
    let relaunch = !!(
      old?.launcher && shortVersion(old.gameVersion) !== shortVersion(s.version)
    );
    manifest.write(staging, m);
    // The staging mark stays until the swap is done, so a cancel at any point
    // leaves a folder cleanup() recognises.
    let diff = manifest.differences(staging, m);
    if (diff.length)
      throw Error(
        "Built folder does not match its manifest: " +
          diff[0].path +
          " " +
          diff[0].problem,
      );
    for (let [mod, digest] of before)
      if (snapshot(mod).digest !== digest)
        throw Error(
          "A source mod changed during the build (" +
            mod +
            "). Nothing was kept; build again.",
        );
    // Swap the new build into place.
    let retired = null;
    if (old) {
      retired = p.join(parent, OLD + crypto.randomBytes(4).toString("hex"));
      fs.renameSync(out, retired);
    }
    try {
      fs.renameSync(staging, out);
      swapped = true;
    } catch (e) {
      if (retired) fs.renameSync(retired, out);
      throw e;
    }
    fs.rmSync(p.join(out, MARK), { force: true });
    if (retired) manifest.remove(retired, { launcher: false });
    if (relaunch) {
      try {
        register(out, s, m.launcher.file);
      } catch (e) {
        notes.push("The launcher .mod was not updated: " + e.message);
      }
    }
    let textures = files.filter((f) => f.op !== "descriptor");
    return {
      ok: true,
      dir: out,
      files: textures.length,
      reused,
      written,
      saved: textures.reduce((n, f) => n + (f.gpuBefore - f.gpuAfter), 0),
      bytes: textures.reduce((n, f) => n + f.outBytes, 0),
      failed: failed.slice(0, 200),
      failedCount: failed.length,
      notes: notes.slice(0, 200),
      launcher: m.launcher?.file || null,
      elapsed: Date.now() - start,
      gameVersion: s.version || "",
    };
  } catch (e) {
    if (workers) await workers.close().catch(() => {});
    if (!swapped) fs.rmSync(staging, { recursive: true, force: true });
    throw e;
  }
}
// Write <user mod folder>/ModScope-Lean-Textures.mod so Irony and the Paradox
// launcher list the mod. Only on the user's confirmation; recorded for removal.
function register(dir, s, existing) {
  dir = fs.realpathSync(dir);
  let m = manifest.read(dir);
  let user = s?.userDir?.path || (existing && p.dirname(p.dirname(existing)));
  if (!user)
    throw Error("The game's user folder was not found. Set it in Settings.");
  let mods = p.join(user, "mod");
  if (!fs.existsSync(mods)) throw Error("No mod folder in " + user);
  let file = p.join(mods, FOLDER + ".mod");
  if (fs.existsSync(file) && hashFile(file) !== m.launcher?.sha)
    throw Error(
      file +
        " already exists and was not written by ModScope. Remove it or rename it first.",
    );
  let text = Buffer.from(descriptor(m.gameVersion, dir));
  place(file, text);
  if (hashFile(file) !== sha(text))
    throw Error("The launcher file did not save correctly.");
  m.launcher = { file, sha: sha(text) };
  manifest.write(dir, m);
  return { file };
}
module.exports = {
  build,
  register,
  cleanup,
  descriptor,
  FOLDER,
  TITLE,
  STAGING,
  MARK,
  walk,
};
