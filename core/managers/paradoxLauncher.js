const fs = require("fs"),
  os = require("os"),
  p = require("path"),
  { DatabaseSync } = require("node:sqlite");
const {
  entry,
  comparePosition,
  fromDlcLoad,
  unsupported,
} = require("./common");
// Table and column names come from reading Irony Mod Manager's source (its launcher
// importer). They have NOT been checked against a real launcher-v2.sqlite yet, so
// everything is discovered with PRAGMA table_info and any surprise falls back to
// dlc_load.json with a reason. Nothing here ever opens or writes the original database.
const DB_NAMES = ["launcher-v2.sqlite", "launcher-v2_openbeta.sqlite"];
const MOD_COLS = [
  "id",
  "displayName",
  "name",
  "steamId",
  "pdxId",
  "gameRegistryId",
  "dirPath",
  "source",
  "status",
];
const schemaError = (m) => Object.assign(Error(m), { schema: true });
const sleep = (ms) =>
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const truthy = (v) =>
  v === 1 || v === 1n || v === true || /^(1|true)$/i.test(String(v));
const quote = (s) => '"' + String(s).replaceAll('"', '""') + '"';

function dbFile(ctx) {
  if (!ctx?.userDir) return null;
  return (
    DB_NAMES.map((n) => p.join(ctx.userDir, n)).find((f) => fs.existsSync(f)) ||
    null
  );
}
// The launcher may be running and writing. Copy the database with its -wal and -shm
// files into a private temp folder and read only the copy.
function snapshot(file) {
  let dir = fs.mkdtempSync(p.join(os.tmpdir(), "modscope-launcher-")),
    copy = p.join(dir, "snapshot.sqlite"),
    cleanup = () => fs.rmSync(dir, { recursive: true, force: true });
  try {
    fs.copyFileSync(file, copy);
    for (let ext of ["-wal", "-shm"])
      if (fs.existsSync(file + ext)) fs.copyFileSync(file + ext, copy + ext);
  } catch (e) {
    cleanup();
    throw e;
  }
  return { copy, cleanup };
}
// The three copies are not atomic, so a write in between can tear them. Retry once.
function withDb(file, fn) {
  let last;
  for (let attempt = 0; attempt < 2; attempt++) {
    let snap = snapshot(file),
      db;
    try {
      db = new DatabaseSync(snap.copy, { readOnly: true });
      return fn(db);
    } catch (e) {
      if (e.schema) throw e;
      last = e;
    } finally {
      try {
        db?.close();
      } catch {}
      snap.cleanup();
    }
    sleep(150);
  }
  throw last;
}
function schemaOf(db) {
  let tables = {};
  for (let t of db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )
    .all())
    tables[t.name] = db
      .prepare("PRAGMA table_info(" + quote(t.name) + ")")
      .all()
      .map((c) => ({ name: c.name, type: c.type }));
  let migrations = [];
  if (tables.knex_migrations?.some((c) => c.name === "name"))
    migrations = db
      .prepare("SELECT name FROM knex_migrations")
      .all()
      .map((r) => r.name);
  let guess = migrations.includes("addModShortDescription")
    ? "newer (position integer, split descriptions)"
    : migrations.includes("modifyPositionToInteger")
      ? "mid (position integer)"
      : "older or unknown (position text)";
  return { tables, migrations, guess };
}
function need(schema, table, cols) {
  let t = schema.tables[table];
  if (!t) throw schemaError("Table not found: " + table);
  let have = new Set(t.map((c) => c.name)),
    missing = cols.filter((c) => !have.has(c));
  if (missing.length)
    throw schemaError(
      "Columns not found in " + table + ": " + missing.join(", "),
    );
}
function readLauncher(file) {
  return withDb(file, (db) => {
    let schema = schemaOf(db);
    need(schema, "playsets", ["id", "name", "isActive"]);
    need(schema, "playsets_mods", [
      "playsetId",
      "modId",
      "position",
      "enabled",
    ]);
    need(schema, "mods", ["id"]);
    const cols = (t, wanted) =>
      wanted
        .filter((c) => schema.tables[t].some((x) => x.name === c))
        .map(quote)
        .join(", ");
    let playsets = db
        .prepare(
          "SELECT " +
            cols("playsets", ["id", "name", "isActive", "isRemoved"]) +
            " FROM playsets",
        )
        .all(),
      links = db
        .prepare(
          "SELECT " +
            cols("playsets_mods", [
              "playsetId",
              "modId",
              "position",
              "enabled",
            ]) +
            " FROM playsets_mods",
        )
        .all(),
      mods = new Map(
        db
          .prepare("SELECT " + cols("mods", MOD_COLS) + " FROM mods")
          .all()
          .map((m) => [m.id, m]),
      ),
      byPlayset = new Map();
    for (let l of links)
      (
        byPlayset.get(l.playsetId) ||
        byPlayset.set(l.playsetId, []).get(l.playsetId)
      ).push(l);
    return {
      schema: {
        guess: schema.guess,
        migrations: schema.migrations,
        tables: schema.tables,
      },
      playsets: playsets.map((pl) => ({
        id: pl.id,
        name: pl.name,
        active: truthy(pl.isActive),
        removed: pl.isRemoved != null && truthy(pl.isRemoved),
        mods: (byPlayset.get(pl.id) || [])
          .sort((a, b) => comparePosition(a.position, b.position))
          .map((l, i) => {
            let m = mods.get(l.modId);
            return entry({
              position: i + 1,
              enabled: truthy(l.enabled),
              name: m?.displayName ?? m?.name,
              steamId: m?.steamId,
              pdxId: m?.pdxId,
              descriptor: m?.gameRegistryId,
              path: m?.dirPath,
              source: m?.source,
              status: m?.status,
              unresolved: !m,
            });
          }),
      })),
    };
  });
}
const source = (f) => (f ? p.basename(f) : DB_NAMES[0]);
function listPlaysets(ctx) {
  let file = dbFile(ctx);
  if (!file)
    return {
      ...unsupported("No launcher database in the Paradox data folder."),
      source: DB_NAMES[0],
      playsets: [],
    };
  try {
    let r = readLauncher(file);
    return {
      ok: true,
      source: source(file),
      schema: { guess: r.schema.guess, tables: Object.keys(r.schema.tables) },
      playsets: r.playsets
        .filter((x) => !x.removed)
        .map((x) => ({
          id: x.id,
          name: x.name,
          active: x.active,
          modCount: x.mods.length,
          enabledCount: x.mods.filter((m) => m.enabled).length,
        })),
    };
  } catch (e) {
    return { ...unsupported(e.message), source: source(file), playsets: [] };
  }
}
function activePlayset(ctx) {
  let file = dbFile(ctx),
    why;
  if (!file) why = "No launcher database in the Paradox data folder.";
  else
    try {
      let all = readLauncher(file).playsets.filter((x) => !x.removed),
        active = all.filter((x) => x.active);
      if (!active.length) why = "The launcher database has no active playset.";
      else
        return {
          ok: true,
          source: source(file),
          ...(active.length > 1 && {
            note:
              active.length + " playsets are marked active. Using the first.",
          }),
          playset: {
            id: active[0].id,
            name: active[0].name,
            mods: active[0].mods,
          },
        };
    } catch (e) {
      why = e.message;
    }
  // Graceful fallback: the game's own load list, with the reason shown to the user.
  try {
    return {
      ok: true,
      fallback: true,
      source: "dlc_load.json",
      reason: why,
      playset: {
        id: null,
        name: "Game load list (dlc_load.json)",
        mods: fromDlcLoad(ctx.userDir),
      },
    };
  } catch (e) {
    return {
      ...unsupported(why + " Also could not read dlc_load.json: " + e.message),
      source: source(file),
    };
  }
}
module.exports = {
  id: "paradoxLauncher",
  name: "Paradox Launcher",
  // Every game whose launcher list is dlc_load.json (core/games/*.json).
  games: Object.values(require("../games").games)
    .filter((x) => x.activation?.format === "paradox-dlc-load")
    .map((x) => x.id),
  detect(ctx) {
    let evidence = [
      ...DB_NAMES,
      "dlc_load.json",
      "game_data.json",
      "mods_registry.json",
    ].filter((n) => ctx?.userDir && fs.existsSync(p.join(ctx.userDir, n)));
    return { present: evidence.length > 0, evidence };
  },
  listPlaysets,
  activePlayset,
  readCollectionFile: () =>
    unsupported("The launcher does not use collection files."),
  exportFor: () => unsupported("ModScope never writes to the launcher."),
  // exposed for the environment report and tests
  _internal: { dbFile, readLauncher, withDb, schemaOf, DB_NAMES },
};
