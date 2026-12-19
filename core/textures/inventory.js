// Read-only texture inventory for Crusader Kings III. Lists every DDS that wins
// the load order among enabled mods, reading only the first 148 bytes of each.
// Nothing here opens a file for writing.
const fs = require("fs"),
  p = require("path");
const { inventory: walkMod } = require("../optimise/walk");
const { replaces } = require("../patch/ck3rules");
const dds = require("./dds");
const NAME = "modscope-lean.json";
const HEAD = dds.HEADER + dds.DX10;

const active = (m) =>
  m && !m.missing && !m.plugin && m.enabled === true && m.path;
// Enabled mods in load order, without ModScope's own lean mod.
function ordered(s) {
  let list = (s.mods || [])
    .map((m, i) => ({ m, i }))
    .filter(({ m }) => active(m));
  let pos = list.map((x) => x.m.pos);
  if (!list.length) throw Error("No enabled mods in this scan.");
  if (pos.some((x) => !x) || new Set(pos).size !== pos.length)
    throw Error(
      "The active load order is unknown. Confirm it in Load Order or import the playset, then plan again.",
    );
  list.sort((a, b) => a.m.pos - b.m.pos);
  let lean = list.filter(({ m }) => isLean(m.path));
  return { list: list.filter((x) => !lean.includes(x)), lean };
}
function isLean(dir) {
  try {
    return fs.lstatSync(p.join(dir, NAME)).isFile();
  } catch {
    return false;
  }
}
// Read and parse a DDS header. Returns { info } or { error }.
function header(abs, size) {
  let fd;
  try {
    fd = fs.openSync(abs, "r");
    let buf = Buffer.alloc(Math.min(HEAD, size));
    fs.readSync(fd, buf, 0, buf.length, 0);
    return { info: dds.parse(buf, size) };
  } catch (e) {
    return { error: e.message };
  } finally {
    if (fd != null) fs.closeSync(fd);
  }
}
// The small, serialisable part of a parsed header.
const brief = (x) => ({
  w: x.width,
  h: x.height,
  mips: x.mips,
  full: x.full,
  format: x.format,
  kind: x.kind,
  layout: x.layout,
  gpu: x.gpu,
  block: x.fmt.block || 0,
  bpp: x.fmt.bpp || 0,
  dx10: !!x.fmt.dx10,
  srgb: !!x.fmt.srgb,
  alpha: !!x.fmt.alpha,
  compressible: !!x.fmt.compressible,
});
// Formats the base game ships, per area and role: "models|diffuse" -> {BC3: n}.
function vanilla(dir, progress = () => {}) {
  let out = {},
    count = 0;
  if (!dir) return { formats: out, count, found: false };
  let root = p.join(dir, "gfx");
  if (!fs.existsSync(root)) return { formats: out, count, found: false };
  let inv = walkMod(root, { files: 400000 });
  for (let f of inv.files) {
    if (!f.path.endsWith(".dds")) continue;
    let rel = "gfx/" + f.path,
      h = header(f.abs, f.size);
    if (!h.info) continue;
    let k = dds.area(rel) + "|" + dds.role(rel),
      name = h.info.format + (h.info.fmt.dx10 ? ":dx10" : ":dx9");
    (out[k] ??= {})[name] = (out[k][name] || 0) + 1;
    if (++count % 2000 === 0)
      progress({ name: "Reading game textures", count });
  }
  return { formats: out, count, found: true };
}
// Every DDS among enabled mods: who wins, what it costs.
function inventory(s, progress = () => {}, { headers = true } = {}) {
  let { list, lean } = ordered(s),
    byPath = new Map(),
    notes = [],
    count = 0;
  for (let [n, { m, i }] of list.entries()) {
    progress({
      name: "Reading mod " + (n + 1) + " of " + list.length + " · " + m.name,
      count,
    });
    let inv = walkMod(m.path);
    if (inv.partial)
      notes.push(
        m.name +
          ": folder only partly read (" +
          (inv.errors[0] || "size limits") +
          ").",
      );
    for (let f of inv.files) {
      if (!f.path.endsWith(".dds")) continue;
      let real = p.relative(m.path, f.abs).split(p.sep).join("/");
      let e = byPath.get(f.path);
      if (!e) byPath.set(f.path, (e = []));
      e.push({ mod: i, pos: m.pos, rel: real, abs: f.abs, size: f.size });
      count++;
    }
  }
  let winners = [],
    overridden = [],
    hidden = [],
    read = 0;
  for (let [path, copies] of byPath) {
    let win = copies[copies.length - 1],
      dir = p.posix.dirname(path);
    for (let c of copies.slice(0, -1))
      overridden.push({ path, mod: c.mod, by: win.mod, size: c.size });
    // A later mod's replace_path hides this folder, so nothing here loads.
    let hider = list.find(
      ({ m }) => m.pos > win.pos && replaces(m.replace, path),
    );
    if (hider) {
      hidden.push({ path, mod: win.mod, by: hider.i, size: win.size });
      continue;
    }
    if (!headers) {
      winners.push({ path, rel: win.rel, abs: win.abs, mod: win.mod });
      continue;
    }
    let st;
    try {
      st = fs.statSync(win.abs);
    } catch (e) {
      notes.push(path + ": " + e.message);
      continue;
    }
    let h = header(win.abs, st.size);
    if (++read % 2000 === 0)
      progress({ name: "Reading texture headers", count: read });
    winners.push({
      path,
      rel: win.rel,
      abs: win.abs,
      mod: win.mod,
      size: st.size,
      mtime: st.mtimeMs,
      area: dds.area(path),
      role: dds.role(path),
      dir,
      ...(h.info ? { info: brief(h.info) } : { error: h.error }),
    });
  }
  return {
    winners,
    overridden,
    hidden,
    notes,
    lean: lean.map(({ m, i }) => ({ i, path: m.path, pos: m.pos })),
    order: list.map(({ m, i }) => ({ i, path: m.path, pos: m.pos })),
  };
}
module.exports = { inventory, vanilla, header, brief, ordered, isLean, NAME };
