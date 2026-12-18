const fs = require("fs"),
  os = require("os"),
  p = require("path");
const { adapter } = require("./adapters"),
  { detectAll } = require("./managers"),
  launcher = require("./managers/paradoxLauncher");
// Read-only probe of a game's launcher and manager files. The result is meant to be pasted
// or sent to the developer to calibrate ModScope against a real machine, so it records
// STRUCTURE only: which files exist, sizes, table and column names, value shapes and
// counts. It never includes playset names, mod names or raw paths, and paths that do
// appear are redacted. Nothing is written anywhere.
const FILES = [
  "dlc_load.json",
  "game_data.json",
  "mods_registry.json",
  "playsets.json",
  "content_load.json",
  "launcher-v2.sqlite",
  "launcher-v2_openbeta.sqlite",
];
const note = (list, text) => list.length < 100 && list.push(text);
const kind = (v) =>
  v === null ? "null" : Array.isArray(v) ? "array" : typeof v;
function describe(v) {
  if (Array.isArray(v))
    return {
      type: "array",
      length: v.length,
      itemTypes: [...new Set(v.slice(0, 50).map(kind))],
    };
  if (v && typeof v === "object")
    return { type: "object", keys: Object.keys(v).slice(0, 60) };
  return { type: kind(v) };
}
// mods_registry.json is a map keyed by generated IDs. Keys are noise, entry shape is signal.
function describeRegistry(v) {
  let values =
    v && typeof v === "object" && !Array.isArray(v) ? Object.values(v) : null;
  if (!values || !values.every((x) => x && typeof x === "object"))
    return describe(v);
  let keys = new Set(),
    status = {};
  for (let x of values.slice(0, 50)) for (let k of Object.keys(x)) keys.add(k);
  for (let x of values) {
    let s = typeof x.status === "string" ? x.status : "(none)";
    status[s] = (status[s] || 0) + 1;
  }
  return {
    type: "map",
    entries: values.length,
    entryKeys: [...keys].slice(0, 60),
    statusCounts: status,
  };
}
function describeJson(name, userDir, notes) {
  let file = p.join(userDir, name);
  try {
    if (fs.statSync(file).size > 33554432)
      return { error: "larger than 32 MiB, not read" };
    let json = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
    if (name === "mods_registry.json") return describeRegistry(json);
    let out = describe(json);
    if (json && typeof json === "object" && !Array.isArray(json))
      out.values = Object.fromEntries(
        Object.entries(json)
          .slice(0, 30)
          .map(([k, x]) => [k, describe(x)]),
      );
    if (name === "dlc_load.json" && Array.isArray(json?.enabled_mods)) {
      let shapes = { workshopStyle: 0, localStyle: 0, other: 0 };
      for (let d of json.enabled_mods)
        typeof d === "string" && /(^|[\\/])ugc_\d+\.mod$/i.test(d)
          ? shapes.workshopStyle++
          : typeof d === "string" && /\.mod$/i.test(d)
            ? shapes.localStyle++
            : shapes.other++;
      out.enabledModShapes = shapes;
    }
    return out;
  } catch (e) {
    note(notes, name + ": " + e.message);
    return { error: e.message };
  }
}
function classifyPath(d, userDir) {
  if (typeof d !== "string" || !d) return "none";
  let x = d.replaceAll("\\", "/").toLowerCase();
  if (x.includes("/steamapps/workshop/")) return "steamWorkshop";
  if (
    userDir &&
    x.startsWith(userDir.replaceAll("\\", "/").toLowerCase() + "/mod/")
  )
    return "userModFolder";
  return "elsewhere";
}
function probeLauncher(file, userDir, notes) {
  try {
    return launcher._internal.withDb(file, (db) => {
      let schema = launcher._internal.schemaOf(db),
        out = {
          readable: true,
          sqliteVersion: db.prepare("SELECT sqlite_version() AS v").get().v,
          schemaGuess: schema.guess,
          migrations: schema.migrations,
          tables: {},
        },
        q = (sql) => {
          try {
            return db.prepare(sql).all();
          } catch (e) {
            note(notes, "query failed: " + e.message);
            return null;
          }
        },
        has = (t, c) => schema.tables[t]?.some((x) => x.name === c);
      for (let [t, cols] of Object.entries(schema.tables))
        out.tables[t] = {
          columns: cols.map((c) => c.name + (c.type ? " " + c.type : "")),
          rows:
            q(
              'SELECT COUNT(*) AS n FROM "' + t.replaceAll('"', '""') + '"',
            )?.[0]?.n ?? null,
        };
      if (has("playsets", "isActive")) {
        let r = q(
          "SELECT isActive AS v, COUNT(*) AS n FROM playsets GROUP BY isActive",
        );
        out.playsets = {
          isActiveValues:
            r && Object.fromEntries(r.map((x) => [String(x.v), x.n])),
        };
      }
      if (has("playsets_mods", "position")) {
        out.positionStorage = q(
          "SELECT typeof(position) AS t, COUNT(*) AS n FROM playsets_mods GROUP BY 1",
        );
        out.positionSamples = q(
          "SELECT position FROM playsets_mods ORDER BY position LIMIT 3",
        )?.map((x) => x.position);
      }
      for (let c of ["source", "status"])
        if (has("mods", c)) {
          let r = q(
            'SELECT "' + c + '" AS v, COUNT(*) AS n FROM mods GROUP BY 1',
          );
          (out.mods ||= {})[c + "Counts"] =
            r && Object.fromEntries(r.map((x) => [String(x.v), x.n]));
        }
      if (has("mods", "dirPath")) {
        let counts = {};
        for (let x of q("SELECT dirPath FROM mods") || []) {
          let k = classifyPath(x.dirPath, userDir);
          counts[k] = (counts[k] || 0) + 1;
        }
        (out.mods ||= {}).dirPathCounts = counts;
      }
      if (has("mods", "gameRegistryId")) {
        let counts = { workshopStyle: 0, localStyle: 0, none: 0, other: 0 };
        for (let x of q("SELECT gameRegistryId AS d FROM mods") || [])
          typeof x.d !== "string" || !x.d
            ? counts.none++
            : /(^|[\\/])ugc_\d+\.mod$/i.test(x.d)
              ? counts.workshopStyle++
              : /\.mod$/i.test(x.d)
                ? counts.localStyle++
                : counts.other++;
        (out.mods ||= {}).gameRegistryIdShapes = counts;
      }
      return out;
    });
  } catch (e) {
    note(notes, "launcher database: " + e.message);
    return { readable: false, error: e.message };
  }
}
// Replaces known folders first (longest first), then any "Users\<name>" or "/home/<name>".
function redactor(known) {
  let pairs = known
    .filter(([a]) => typeof a === "string" && a.length > 3)
    .flatMap(([a, b]) => [
      [a, b],
      [a.replaceAll("\\", "/"), b],
      [a.replaceAll("/", "\\"), b],
    ])
    .sort((a, b) => b[0].length - a[0].length);
  const text = (s) => {
    for (let [a, b] of pairs) s = s.split(a).join(b);
    return s.replace(/([\\/](?:Users|home)[\\/])[^\\/\s"']+/gi, "$1<user>");
  };
  const walk = (v) =>
    typeof v === "string"
      ? text(v)
      : Array.isArray(v)
        ? v.map(walk)
        : v && typeof v === "object"
          ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]))
          : v;
  return walk;
}
async function build(g, opts = {}) {
  let notes = [],
    ad = adapter(g),
    userDir = ad.user,
    ctx = { gameId: g.id, userDir, ironyPath: opts.ironyPath },
    exists = userDir && fs.existsSync(userDir),
    report = {
      tool: "ModScope environment report",
      schema: 1,
      generated: new Date().toISOString(),
      modscope: require("../package.json").version,
      redacted: true,
      platform: {
        os: process.platform,
        arch: process.arch,
        node: process.versions.node,
        electron: process.versions.electron || null,
      },
      game: { id: g.id, name: g.name ?? null, version: g.version ?? null },
      dataFolder: { ...ad.userDir, path: userDir, found: !!exists },
      files: [],
      json: {},
      launcher: null,
      managers: [],
      irony: {
        configured: !!opts.ironyPath,
        exists: !!(opts.ironyPath && fs.existsSync(opts.ironyPath)),
      },
      notes,
    };
  if (!exists)
    note(notes, "Paradox data folder not found. Nothing else could be probed.");
  else {
    for (let name of FILES)
      for (let n of [name, name + "-wal", name + "-shm"]) {
        let f = p.join(userDir, n);
        try {
          let s = fs.statSync(f);
          report.files.push({
            name: n,
            exists: true,
            bytes: s.size,
            modified: s.mtime.toISOString(),
          });
        } catch {
          if (n === name) report.files.push({ name: n, exists: false });
        }
      }
    for (let name of FILES.filter((n) => n.endsWith(".json")))
      if (report.files.some((f) => f.name === name && f.exists))
        report.json[name] = describeJson(name, userDir, notes);
    let db = launcher._internal.dbFile(ctx);
    if (db)
      report.launcher = {
        file: p.basename(db),
        ...probeLauncher(db, userDir, notes),
      };
    else
      report.launcher = {
        file: null,
        readable: false,
        error: "No launcher database file",
      };
    try {
      report.managers = await detectAll(ctx);
    } catch (e) {
      note(notes, "manager detection: " + e.message);
    }
  }
  let known = [
    [userDir, "<paradox-data>"],
    [opts.documents || g.docs, "<documents>"],
    [opts.home || os.homedir(), "<home>"],
    [opts.ironyPath, "<irony-program>"],
  ];
  return redactor(known)(report);
}
module.exports = { build, redactor, FILES };
