// XCOM 2: two mods assign different values to one INI setting. The user picks the
// value, so every XCOM operation is Assisted. The game merges mod Config folders by
// mod root (XComEngine.ini ModRootDirs, set by the XCOM 2 Launcher) and then by
// folder name. ModScope uses that to predict which value the game uses now and
// where the patch folder must go to load last. The game does not guarantee that
// order, so ModScope still checks the game's merged INI after launch.
const fs = require("fs"),
  p = require("path");
const { lower } = require("../discovery");
const { resolveCase } = require("./util");
const launcher = require("../managers/xcom2Launcher");
const FOLDER = "ModScopeCompatibilityPatch";

// Predicted merge order of every enabled mod, ignoring an installed copy of the patch.
function predict(s, g) {
  let mods = (s.mods || [])
    .filter((m) => m.enabled === true && m.path && !m.missing)
    .filter((m) => lower(p.basename(m.path)) !== lower(FOLDER))
    .map((m) => ({ id: m.id, path: m.path }));
  try {
    let r = launcher.configOrder(
      {
        userDir: s.userDir?.path || g?.user,
        gameDir: s.dir || g?.dir,
        wotc: g?.wotc,
        amlPath: g?.amlPath,
      },
      mods,
    );
    return r.ok ? r : null;
  } catch {
    return null;
  }
}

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
function candidate(f, s, g) {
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
  let order = predict(s, g),
    rank = (i) =>
      order?.order.find((x) => x.path === s.mods[i].path)?.position ?? null;
  for (let r of rows) r.rank = rank(r.i);
  let known = !!order && rows.every((r) => r.rank != null);
  if (known) rows.sort((a, b) => a.rank - b.rank);
  return {
    path,
    section,
    key,
    rows,
    fileName: p.basename(rows.at(-1).file),
    prediction: known
      ? {
          winner: rows.at(-1).i,
          raw: rows.at(-1).raw,
          basis: order.basis,
          caveat: order.caveat,
          roots: order.lastRoots(FOLDER),
        }
      : null,
  };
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
module.exports = { value, candidate, outcome, descriptor, predict, FOLDER };
