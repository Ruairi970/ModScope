const fs = require("fs"),
  p = require("path"),
  zip = require("yauzl");
const { entry, comparePosition, readJson, unsupported } = require("./common");
// Formats below were read from Irony Mod Manager's source (bcssov/IronyModManager) and
// have NOT been checked against files exported by a real Irony install yet:
//  1. Native collection export: a ZIP whose "exported.json" entry is the serialized
//     collection (PascalCase: Game, Name, Mods, ModNames, ModPaths, ModIds[{ParadoxId, SteamId}]).
//     Other entries (irony_exported_mods/...) are mod files and are never extracted here.
//  2. "Paradox launcher" JSON: { game, name, mods: [{ displayName, enabled, pdxId, steamId, position }] }.
//     Position is zero-padded hex text (older) or an integer (newer). Irony omits local mods.
// Irony's generated patch/merge mods are named "IronyModManager_<collection>".
const EXPORTED = "exported.json",
  PATCH_PREFIX = "IronyModManager_",
  JSON_LIMIT = 16777216;
const get = (o, k) => {
  let key = Object.keys(o || {}).find(
    (x) => x.toLowerCase() === k.toLowerCase(),
  );
  return key === undefined ? undefined : o[key];
};
const list = (v) => (Array.isArray(v) ? v : []);

function fromLauncherJson(j) {
  let mods = list(get(j, "mods"))
    .map((m, i) => ({ m, i }))
    .sort((a, b) =>
      comparePosition(get(a.m, "position") ?? a.i, get(b.m, "position") ?? b.i),
    );
  let hex = mods.some(({ m }) => String(get(m, "position") ?? "").length > 4);
  return {
    format: "paradox-launcher-json" + (hex ? "-v2" : "-v3"),
    name: get(j, "name") ?? null,
    game: get(j, "game") ?? null,
    warnings: [],
    mods: mods.map(({ m }, n) =>
      entry({
        position: n + 1,
        enabled: get(m, "enabled") !== false,
        name: get(m, "displayName"),
        steamId: get(m, "steamId"),
        pdxId: get(m, "pdxId"),
      }),
    ),
  };
}
function fromCollection(j) {
  // Irony fills Mods (descriptors), ModNames and ModPaths together, so they pair by index
  // when their lengths agree. When they do not, only the primary list is trusted.
  let fields = [
      ["descriptor", list(get(j, "Mods"))],
      ["name", list(get(j, "ModNames"))],
      ["path", list(get(j, "ModPaths"))],
    ].filter(([, a]) => a.length),
    ids = list(get(j, "ModIds")),
    warnings = [],
    aligned = fields.every(([, a]) => a.length === fields[0][1].length);
  if (!aligned) {
    warnings.push(
      "Collection lists differ in length. Using only the " +
        fields[0][0] +
        " list.",
    );
    fields = [fields[0]];
  }
  let count = fields.length ? fields[0][1].length : ids.length;
  if (ids.length && ids.length !== count) {
    warnings.push(
      "ModIds differ in length from the mod list and were ignored.",
    );
    ids = [];
  }
  let mods = [];
  for (let i = 0; i < count; i++)
    mods.push(
      entry({
        position: i + 1,
        ...Object.fromEntries(fields.map(([k, a]) => [k, a[i]])),
        steamId: ids[i] && get(ids[i], "SteamId"),
        pdxId: ids[i] && get(ids[i], "ParadoxId"),
      }),
    );
  return {
    format: "irony-collection",
    name: get(j, "Name") ?? null,
    game: get(j, "Game") ?? null,
    patchModEnabled: get(j, "PatchModEnabled") ?? null,
    warnings,
    mods,
  };
}
function parse(j) {
  if (j && typeof j === "object" && !Array.isArray(j)) {
    // Launcher JSON uses exact lowercase keys and objects in "mods". Irony's own collection
    // is PascalCase with plain strings in "Mods", so matching must not be case-insensitive here.
    if (
      Array.isArray(j.mods) &&
      "game" in j &&
      "name" in j &&
      j.mods.every((m) => m && typeof m === "object" && !Array.isArray(m))
    )
      return fromLauncherJson(j);
    if (
      ["Mods", "ModNames", "ModPaths", "ModIds"].some((k) =>
        Array.isArray(get(j, k)),
      )
    )
      return fromCollection(j);
  }
  throw Error("Not a recognised Irony or launcher collection");
}
// Reads only the exported.json entry. Entry headers are listed without decompressing
// anything else, and the one entry read is size-capped and checksum-verified.
function readZip(file) {
  return new Promise((resolve, reject) => {
    zip.open(file, { lazyEntries: true, strictFileNames: true }, (err, z) => {
      if (err) return reject(err);
      let others = 0,
        n = 0,
        found = null,
        fail = (e) => (z.close(), reject(e));
      z.on("error", fail)
        .on("end", () =>
          found
            ? resolve({ data: found, files: others })
            : reject(Error("No " + EXPORTED + " in this archive")),
        )
        .on("entry", (e) => {
          if (++n > 100000) return fail(Error("Archive has too many entries"));
          if (e.fileName.toLowerCase() !== EXPORTED || found) {
            if (!e.fileName.endsWith("/")) others++;
            return z.readEntry();
          }
          if (e.isEncrypted() || e.uncompressedSize > JSON_LIMIT)
            return fail(Error(EXPORTED + " is encrypted or too large"));
          z.openReadStream(e, (err, s) => {
            if (err) return fail(err);
            let chunks = [],
              size = 0;
            s.on("error", fail)
              .on("data", (b) => {
                if ((size += b.length) > e.uncompressedSize)
                  s.destroy(Error("Size mismatch"));
                else chunks.push(b);
              })
              .on("end", () => {
                let b = Buffer.concat(chunks);
                if (
                  b.length !== e.uncompressedSize ||
                  require("node:zlib").crc32(b) !== e.crc32
                )
                  return fail(Error(EXPORTED + " failed checksum validation"));
                found = b;
                z.readEntry();
              });
          });
        });
      z.readEntry();
    });
  });
}
async function readCollectionFile(file) {
  try {
    let head = Buffer.alloc(4),
      fd = fs.openSync(file, "r");
    try {
      fs.readSync(fd, head, 0, 4, 0);
    } finally {
      fs.closeSync(fd);
    }
    if (head.toString("latin1", 0, 2) === "PK") {
      let { data, files } = await readZip(file),
        r = parse(JSON.parse(data.toString("utf8").replace(/^\uFEFF/, "")));
      return { ok: true, ...r, bundledFiles: files };
    }
    return { ok: true, ...parse(readJson(file, JSON_LIMIT)) };
  } catch (e) {
    return unsupported(
      e instanceof SyntaxError ? "Not valid JSON: " + e.message : e.message,
    );
  }
}
// Irony's own store: %APPDATA%\Mario\IronyModManager\Database_<version>.json, a list of
// { Type, Name, Value } records. "ModCollection" holds every collection, in load order,
// with IsSelected on the active one. Read only; the newest Database_*.json wins.
const IRONY_GAME = { 1158310: "CrusaderKings3" };
function storeFile(ctx = {}) {
  let dir =
    ctx.ironyData ||
    (process.env.APPDATA &&
      p.join(process.env.APPDATA, "Mario", "IronyModManager"));
  if (!dir || !fs.existsSync(dir))
    throw Error("Irony's data folder was not found.");
  let files = fs
    .readdirSync(dir)
    .filter((f) => /^Database_[\d.]+\.json$/i.test(f))
    .map((f) => p.join(dir, f))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  if (!files.length) throw Error("Irony's database file was not found.");
  return files[0];
}
function readStore(ctx = {}) {
  let file = storeFile(ctx),
    data = readJson(file, 67108864),
    records = Array.isArray(data) ? data : Object.values(data || {}),
    rec = records.find((r) => r && get(r, "Name") === "ModCollection"),
    game = IRONY_GAME[ctx.gameId || "1158310"];
  if (!rec) throw Error("Irony's database has no collections.");
  let collections = list(get(rec, "Value"))
    .filter((c) => !game || !get(c, "Game") || get(c, "Game") === game)
    .map((c) => ({ ...fromCollection(c), selected: !!get(c, "IsSelected") }));
  return { file, collections };
}
const isPatchName = (n) => typeof n === "string" && n.startsWith(PATCH_PREFIX);
module.exports = {
  id: "irony",
  name: "Irony Mod Manager",
  games: ["1158310"],
  detect(ctx) {
    let evidence = [];
    if (ctx?.ironyPath && fs.existsSync(ctx.ironyPath))
      evidence.push("Irony program configured");
    try {
      let mods = p.join(ctx.userDir, "mod");
      for (let f of fs.readdirSync(mods))
        if (isPatchName(f) && /\.mod$/i.test(f))
          evidence.push("Irony patch mod: " + f);
    } catch {}
    return { present: evidence.length > 0, evidence };
  },
  listPlaysets(ctx) {
    try {
      let { file, collections } = readStore(ctx);
      return {
        ok: true,
        source: p.basename(file),
        playsets: collections.map((c, i) => ({
          id: String(i),
          name: c.name,
          active: !!c.selected,
          modCount: c.mods.length,
          enabledCount: c.mods.length,
        })),
      };
    } catch (e) {
      return {
        ...unsupported(
          e.message + " Import an exported collection file instead.",
        ),
        source: "irony",
        playsets: [],
      };
    }
  },
  activePlayset(ctx) {
    try {
      let { file, collections } = readStore(ctx),
        active = collections.find((c) => c.selected);
      if (!active) throw Error("No Irony collection is selected.");
      return {
        ok: true,
        source: p.basename(file),
        ...(active.warnings.length && { note: active.warnings.join(" ") }),
        playset: { id: null, name: active.name, mods: active.mods },
      };
    } catch (e) {
      return unsupported(
        e.message + " Import an exported collection file instead.",
      );
    }
  },
  readCollectionFile,
  exportFor: () =>
    unsupported("Export for Irony is planned and not built yet."),
  isPatchName,
  PATCH_PREFIX,
};
