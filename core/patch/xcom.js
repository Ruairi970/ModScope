// XCOM 2: two mods assign different values to one INI setting. The engine merges
// mod configuration in an order ModScope cannot read, so a patch cannot prove it
// wins. Every XCOM operation is therefore Assisted: the user picks the value, the
// patch writes it, and ModScope later checks the game's merged INI to confirm.
const fs = require("fs"),
  p = require("path");
const { lower } = require("../discovery");
const { resolveCase } = require("./util");

// Final scalar assignment for section/key in one file, with original casing.
function value(file, section, key) {
  let text = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""),
    cur = "",
    hit = null;
  for (let line of text.split(/\r?\n/)) {
    let t = line.trim();
    if (!t || /^(;|#|\/\/)/.test(t)) continue;
    let h = t.match(/^\[([^\]]+)\]\s*(?:;.*)?$/);
    if (h) {
      cur = h[1].trim();
      continue;
    }
    let eq = t.indexOf("=");
    if (eq < 1 || lower(cur) !== section) continue;
    if ("!+-.".includes(t[0])) {
      if (lower(t.slice(1, eq).trim()) === key) return { array: true };
      continue;
    }
    if (lower(t.slice(0, eq).trim()) === key)
      hit = {
        section: cur,
        key: t.slice(0, eq).trim(),
        raw: t.slice(eq + 1).trim(),
      };
  }
  return hit;
}
function candidate(f, s) {
  let id = String(f.title).replace(/^Competing assignments • /, ""),
    m = id.match(/^(config\/[^/]+\.ini)\/(.+)\/([^/]+)$/);
  if (!m) return { tier: "Report only", reason: "Not a single INI setting." };
  let [, path, section, key] = m;
  let rows = [];
  for (let i of new Set((f.details || []).map((x) => x.i))) {
    let mod = s.mods[i];
    if (mod?.enabled !== true) continue;
    let file = resolveCase(mod.path, path),
      v = value(file, section, key);
    if (!v) continue;
    if (v.array)
      return {
        tier: "Report only",
        reason: "Array operations depend on merge order.",
      };
    rows.push({ i, file, ...v });
  }
  if (new Set(rows.map((x) => x.raw)).size < 2)
    return {
      tier: "Report only",
      reason: "Fewer than two enabled mods disagree.",
    };
  return { path, section, key, rows, fileName: p.basename(rows.at(-1).file) };
}
// Read the user's merged INI (written by the game at start-up) and report
// whether each chosen value is what the game actually used.
function outcome(userDir, ops) {
  let out = [];
  for (let op of ops) {
    let name = p.basename(op.out),
      file = userDir && p.join(userDir, "XComGame", "Config", name);
    if (!file || !fs.existsSync(file)) {
      out.push({
        op: op.id,
        state: "Not checked",
        detail: "Start the game once with the patch enabled, then check again.",
      });
      continue;
    }
    for (let x of op.values) {
      let got = value(file, lower(x.section), lower(x.key));
      out.push({
        op: op.id,
        key: x.section + " " + x.key,
        state: !got
          ? "Not found"
          : got.raw === x.raw
            ? "Applied"
            : "Overridden",
        detail: got
          ? "Game used " + got.raw
          : "The merged file has no value for this setting.",
      });
    }
  }
  return out;
}
function descriptor(meta) {
  return [
    "[mod]",
    "publishedFileId=0",
    "Title=" + meta.title,
    "Description=" + meta.description.replace(/\r?\n/g, " "),
    "RequiresXPack=" + (meta.wotc ? "true" : "false"),
    "",
  ].join("\r\n");
}
module.exports = { value, candidate, outcome, descriptor };
