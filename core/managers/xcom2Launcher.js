// XCOM 2 Launcher (Alternative Mod Launcher, github.com/X2CommunityCore/xcom2-launcher).
// Read-only. Three sources, all written by the launcher or the game, never edited here:
//   settings.json         the launcher's own list, next to its program. Mods.Entries is
//                         { category: { Index, Entries: [ModEntry] } }; each ModEntry has
//                         Index (list order), ID (DLCName), Name, Path, isActive, WorkshopID.
//                         Saved with DefaultValueHandling.Ignore, so a missing Index means
//                         0 and a missing isActive means false.
//   XComModOptions.ini    [Engine.XComModOptions] ActiveMods, written by the launcher in
//                         Index order. This decides which mods load, not INI merge order.
//   XComEngine.ini        [Engine.DownloadableContentEnumerator] ModRootDirs. The game
//                         merges mod Config folders root by root in this order, and by
//                         folder name inside each root (robojumper, "load order",
//                         robojumper.github.io/too-real/load-order). configOrder() uses it.
// Profile exports (.txt, tab separated) are parsed by core/xcom.js parseAML.
const fs = require("fs"),
  p = require("path");
const { entry, readJson, unsupported } = require("./common");
const { ini } = require("../formats");

const GAME = "268500";
const SETTINGS = "settings.json";
const lower = (s) => String(s ?? "").toLowerCase();

function settingsFile(ctx) {
  let x = ctx?.amlPath;
  if (!x || !fs.existsSync(x)) return null;
  if (fs.statSync(x).isDirectory()) x = p.join(x, SETTINGS);
  return fs.existsSync(x) ? x : null;
}
const configFile = (ctx, name) =>
  ctx?.userDir ? p.join(ctx.userDir, "XComGame", "Config", name) : null;

// One ini key as the merged list the game would see: ! clears, - removes, + and
// plain lines add once.
function iniList(file, section, key) {
  if (!file || !fs.existsSync(file)) return null;
  let text = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""),
    out = [],
    found = false;
  for (let x of ini(text)) {
    if (lower(x.section) !== lower(section) || lower(x.k) !== lower(key))
      continue;
    found = true;
    if (x.op === "!") out = [];
    else if (x.op === "-") out = out.filter((v) => lower(v) !== lower(x.v));
    else if (x.v && !out.some((v) => lower(v) === lower(x.v))) out.push(x.v);
  }
  return found ? out : null;
}
const activeMods = (ctx) =>
  iniList(
    configFile(ctx, "XComModOptions.ini"),
    "Engine.XComModOptions",
    "ActiveMods",
  );
const modRootDirs = (ctx) =>
  iniList(
    configFile(ctx, "XComEngine.ini"),
    "Engine.DownloadableContentEnumerator",
    "ModRootDirs",
  );

// settings.json -> { mods: Entry[] in launcher order, modPaths, wotc, warnings }.
function parseSettings(json) {
  let game = json?.Game;
  if (game != null && String(game) !== GAME && game !== "X2")
    throw Error("This launcher settings file is for another game.");
  let cats = json?.Mods?.Entries;
  if (!cats || typeof cats !== "object")
    throw Error("settings.json has no Mods.Entries list");
  let rows = [],
    n = 0;
  for (let [category, cat] of Object.entries(cats))
    for (let m of Array.isArray(cat?.Entries) ? cat.Entries : [])
      if (m && typeof m.ID === "string" && m.ID)
        rows.push({
          index: Number.isInteger(m.Index) ? m.Index : 0,
          seen: n++,
          category,
          m,
        });
  rows.sort((a, b) => a.index - b.index || a.seen - b.seen);
  let warnings = [];
  let ids = rows.map((r) => lower(r.m.ID));
  let dup = ids.filter((x, i) => ids.indexOf(x) !== i);
  if (dup.length)
    warnings.push(
      "The launcher lists " +
        [...new Set(dup)].length +
        " mod ID(s) more than once. The game loads only one copy of each.",
    );
  return {
    mods: rows.map((r, i) =>
      entry({
        position: i + 1,
        enabled: r.m.isActive === true,
        name: r.m.Name || r.m.ID,
        steamId: r.m.WorkshopID > 0 ? r.m.WorkshopID : null,
        descriptor: r.m.ID,
        path: r.m.Path || null,
        source: "xcom2Launcher:" + r.category,
      }),
    ),
    modPaths: Array.isArray(json.ModPaths)
      ? json.ModPaths.filter((x) => typeof x === "string")
      : [],
    wotc: json.LastLaunchedWotC === true,
    warnings,
  };
}
const readSettings = (file) => parseSettings(readJson(file));

// Compare the launcher's enabled list with what the game will actually read.
function drift(mods, active) {
  if (!active) return [];
  let on = new Set(active.map(lower)),
    mine = new Set(
      mods.filter((m) => m.enabled).map((m) => lower(m.descriptor)),
    );
  let missing = [...mine].filter((x) => !on.has(x)).length,
    extra = [...on].filter((x) => !mine.has(x)).length;
  return missing || extra
    ? [
        "XComModOptions.ini differs from the launcher list (" +
          missing +
          " enabled in the launcher only, " +
          extra +
          " in the game file only). Start the game from the launcher once to sync them.",
      ]
    : [];
}

function activePlayset(ctx) {
  let file = settingsFile(ctx),
    active = activeMods(ctx);
  if (file) {
    let r = readSettings(file);
    return {
      ok: true,
      source: "xcom2Launcher",
      playset: { id: "xcom2Launcher", name: "XCOM 2 Launcher", mods: r.mods },
      warnings: [...r.warnings, ...drift(r.mods, active)],
    };
  }
  if (active)
    return {
      ok: true,
      source: "XComModOptions.ini",
      fallback: true,
      reason: ctx?.amlPath
        ? "No settings.json in the XCOM 2 Launcher folder. Showing the game's ActiveMods list."
        : "XCOM 2 Launcher folder not set. Showing the game's ActiveMods list.",
      playset: {
        id: "activeMods",
        name: "ActiveMods",
        mods: active.map((id, i) =>
          entry({ position: i + 1, name: id, descriptor: id }),
        ),
      },
      warnings: [],
    };
  return unsupported(
    "Neither the XCOM 2 Launcher's settings.json nor XComModOptions.ini could be found.",
  );
}

// settings.json, or a profile exported from the launcher (Export to file).
function readCollectionFile(file) {
  try {
    let text = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "");
    if (/^\s*\{/.test(text)) {
      let r = parseSettings(JSON.parse(text));
      return {
        ok: true,
        format: "xcom2Launcher.settings",
        name: "XCOM 2 Launcher",
        game: GAME,
        mods: r.mods,
        warnings: r.warnings,
      };
    }
    let ids = require("../xcom").parseAML(text);
    if (!ids)
      return unsupported("Not an XCOM 2 Launcher profile or settings file.");
    return {
      ok: true,
      format: "xcom2Launcher.profile",
      name: p.basename(file).replace(/\.[^.]+$/, ""),
      game: GAME,
      mods: ids.map((id) => entry({ name: id, descriptor: id })),
      warnings: [
        "A profile is a set of mods. Its row order is not load order.",
      ],
    };
  } catch (e) {
    return unsupported("Could not read " + p.basename(file) + ": " + e.message);
  }
}

// ---- Config merge order ---------------------------------------------------
const norm = (x) =>
  String(x)
    .replaceAll("\\", "/")
    .replace(/\/{2,}/g, "/")
    .replace(/\/+$/, "")
    .toLowerCase();
const isAbs = (x) => /^([a-z]:)?\//i.test(String(x).replaceAll("\\", "/"));
// Relative roots are relative to Binaries/Win64. Without that folder, match on the
// path's tail after the leading ../ steps.
function rootMatcher(root, bins) {
  if (isAbs(root)) {
    let r = norm(root);
    return (dir) => norm(dir) === r;
  }
  let full = bins.map((b) => norm(p.resolve(b, root.replaceAll("\\", "/"))));
  let tail = norm(root)
    .split("/")
    .filter((x) => x && x !== "." && x !== "..")
    .join("/");
  return (dir) => {
    let d = norm(dir);
    return (
      full.includes(d) || (!!tail && (d === tail || d.endsWith("/" + tail)))
    );
  };
}
// NTFS lists names in upper-case code-unit order. Close to, not exactly, alphabetical.
const byFolder = (a, b) => {
  let x = a.toUpperCase(),
    y = b.toUpperCase();
  return x < y ? -1 : x > y ? 1 : 0;
};
// mods: [{ id, path }]. ctx: { userDir, gameDir?, wotc?, roots? }.
// Returns { ok, roots, order: [{ id, path, root, position }], unplaced, basis, caveat }.
// position is the predicted merge position (later wins for a single value).
function configOrder(ctx, mods) {
  let roots = ctx?.roots || modRootDirs(ctx),
    basis = "XComEngine.ini ModRootDirs";
  if (!roots?.length) {
    let file = settingsFile(ctx);
    if (file) {
      roots = readSettings(file).modPaths;
      basis = "XCOM 2 Launcher mod folders";
    }
  }
  if (!roots?.length)
    return unsupported(
      "No mod folder list found. Start the game once so it writes XComEngine.ini.",
    );
  let g = ctx.gameDir,
    bins = g
      ? (ctx.wotc === false
          ? []
          : [p.join(g, "XCom2-WarOfTheChosen", "Binaries", "Win64")]
        ).concat(ctx.wotc === true ? [] : [p.join(g, "Binaries", "Win64")])
      : [];
  let match = roots.map((r) => rootMatcher(r, bins)),
    order = [],
    unplaced = [];
  let placed = mods.map((m) => {
    let dir = m.path ? p.dirname(m.path) : null,
      root = dir == null ? -1 : match.findIndex((f) => f(dir));
    if (root < 0) unplaced.push(m.id);
    return { ...m, root, folder: m.path ? p.basename(m.path) : "" };
  });
  placed
    .filter((m) => m.root >= 0)
    .sort((a, b) => a.root - b.root || byFolder(a.folder, b.folder))
    .forEach((m, i) =>
      order.push({
        id: m.id,
        path: m.path,
        root: roots[m.root],
        position: i + 1,
      }),
    );
  return {
    ok: true,
    roots,
    order,
    unplaced,
    basis,
    caveat:
      "Predicted from folder order. The game does not guarantee it; Check outcome after launch confirms it.",
    // Roots where a new folder named `name` would load after every placed mod:
    // any root after the last one holding a mod, or that root itself when `name`
    // sorts after each folder in it.
    lastRoots(name) {
      let used = placed.filter((m) => m.root >= 0),
        last = Math.max(-1, ...used.map((m) => m.root));
      return roots.filter(
        (_, r) =>
          r > last ||
          (r === last &&
            used.every((m) => m.root !== r || byFolder(m.folder, name) < 0)),
      );
    },
  };
}

module.exports = {
  id: "xcom2Launcher",
  name: "XCOM 2 Launcher",
  games: [GAME],
  detect(ctx) {
    let evidence = [],
      file = settingsFile(ctx);
    if (file) evidence.push("XCOM 2 Launcher settings.json");
    if (activeMods(ctx)) evidence.push("XComModOptions.ini ActiveMods");
    return { present: !!file, evidence };
  },
  listPlaysets(ctx) {
    let r = activePlayset(ctx);
    if (!r.ok) return { ...r, source: "xcom2Launcher", playsets: [] };
    let mods = r.playset.mods;
    return {
      ok: true,
      source: r.source,
      playsets: [
        {
          id: r.playset.id,
          name: r.playset.name,
          active: true,
          modCount: mods.length,
          enabledCount: mods.filter((m) => m.enabled).length,
        },
      ],
    };
  },
  activePlayset,
  readCollectionFile,
  exportFor: () =>
    unsupported("ModScope never writes launcher files. Export is not offered."),
  configOrder,
  _internal: { parseSettings, iniList, settingsFile, byFolder },
};
