// Synthetic fixtures for the manager layer. The launcher database layout is modelled on
// what Irony Mod Manager's source expects. It has NOT been compared with a real
// launcher-v2.sqlite, so these tests prove ModScope's handling, not the real file format.
const fs = require("fs"),
  p = require("path"),
  zlib = require("node:zlib"),
  { DatabaseSync } = require("node:sqlite");

// version "v2": text hex positions, no isRemoved. "v5": integer positions, isRemoved, migration markers.
function launcherDb(file, { version = "v5", wal = false, drift = null } = {}) {
  let v5 = version === "v5",
    db = new DatabaseSync(file);
  if (wal) db.exec("PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0;");
  db.exec(`
    CREATE TABLE knex_migrations (id integer PRIMARY KEY, name text);
    CREATE TABLE playsets (id text PRIMARY KEY, name text, isActive boolean, loadOrder text${v5 ? ", createdOn integer, isRemoved boolean" : ""});
    CREATE TABLE playsets_mods (playsetId text, modId text, enabled boolean, position ${v5 ? "integer" : "text"});
    CREATE TABLE mods (id text PRIMARY KEY, pdxId text, steamId text, gameRegistryId text, name text, displayName text, dirPath text, source text, status text, version text${v5 ? ", descriptionPdx text" : ""});
    CREATE TABLE unrelated_future_table (x integer);
  `);
  if (drift === "noPosition") {
    db.exec("ALTER TABLE playsets_mods DROP COLUMN position");
  }
  if (drift === "noModsTable") db.exec("DROP TABLE mods");
  let ins = (sql, ...a) => db.prepare(sql).run(...a);
  if (v5) {
    ins(
      "INSERT INTO knex_migrations (name) VALUES (?)",
      "modifyPositionToInteger",
    );
    ins(
      "INSERT INTO knex_migrations (name) VALUES (?)",
      "addModShortDescription",
    );
  }
  const playset = (id, name, active, removed = 0) =>
    v5
      ? ins(
          "INSERT INTO playsets (id, name, isActive, loadOrder, createdOn, isRemoved) VALUES (?,?,?,?,?,?)",
          id,
          name,
          active,
          "",
          1700000000,
          removed,
        )
      : ins(
          "INSERT INTO playsets (id, name, isActive, loadOrder) VALUES (?,?,?,?)",
          id,
          name,
          active,
          "",
        );
  playset("pA", "Secret Playset Name", 1);
  playset("pB", "Other", 0);
  if (v5) playset("pC", "Deleted", 0, 1);
  if (drift !== "noModsTable") {
    const mod = (id, o) =>
      ins(
        `INSERT INTO mods (id, pdxId, steamId, gameRegistryId, name, displayName, dirPath, source, status, version${v5 ? ", descriptionPdx" : ""}) VALUES (?,?,?,?,?,?,?,?,?,?${v5 ? ",?" : ""})`,
        id,
        o.pdx ?? null,
        o.steam ?? null,
        o.reg ?? null,
        o.name,
        o.name,
        o.dir ?? null,
        o.source,
        "ready_to_play",
        "1.0",
        ...(v5 ? ["d"] : []),
      );
    mod("m1", {
      name: "Super Secret Mod",
      steam: "111",
      reg: "mod/ugc_111.mod",
      dir: "C:/Steam/steamapps/workshop/content/1158310/111",
      source: "steam",
    });
    mod("m2", {
      name: "Second",
      steam: "222",
      reg: "mod/ugc_222.mod",
      dir: "C:/Steam/steamapps/workshop/content/1158310/222",
      source: "steam",
    });
    mod("m3", {
      name: "Paradox One",
      pdx: "333",
      reg: "mod/ugc_333.mod",
      dir: "C:/pdx/333",
      source: "pdx",
    });
    mod("m4", {
      name: "Local One",
      reg: "mod/local_one.mod",
      dir: "D:/dev/local_one",
      source: "local",
    });
  }
  if (drift !== "noPosition") {
    // Insert out of order and with a position width trap (2 vs 10 vs 1) to catch text sorting.
    let pos = v5
        ? [2, 10, 1, 5]
        : ["0000001002", "0000001010", "0000001001", "0000001005"],
      link = (set, mod, en, ps) =>
        ins(
          "INSERT INTO playsets_mods (playsetId, modId, enabled, position) VALUES (?,?,?,?)",
          set,
          mod,
          en,
          ps,
        );
    link("pA", "m2", 1, pos[0]); // 2nd
    link("pA", "m4", 1, pos[1]); // last
    link("pA", "m1", 1, pos[2]); // 1st
    link("pA", "m3", 0, pos[3]); // disabled, 3rd
    link("pA", "ghost", 1, v5 ? 11 : "0000001011"); // link to a mod row that does not exist
    link("pB", "m1", 1, pos[2]);
  }
  return db; // caller closes
}
const crc = (b) => zlib.crc32(b);
// Minimal "stored" ZIP, enough for yauzl. entries: { name: Buffer|string }
function makeZip(entries, { badCrc = false } = {}) {
  let local = [],
    central = [],
    offset = 0;
  for (let [name, data] of Object.entries(entries)) {
    let n = Buffer.from(name),
      d = Buffer.from(data),
      c = crc(d) ^ (badCrc && name === "exported.json" ? 1 : 0),
      h = Buffer.alloc(30),
      z = Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50, 0);
    h.writeUInt16LE(20, 4);
    h.writeUInt32LE(c >>> 0, 14);
    h.writeUInt32LE(d.length, 18);
    h.writeUInt32LE(d.length, 22);
    h.writeUInt16LE(n.length, 26);
    z.writeUInt32LE(0x02014b50, 0);
    z.writeUInt16LE(20, 4);
    z.writeUInt16LE(20, 6);
    z.writeUInt32LE(c >>> 0, 16);
    z.writeUInt32LE(d.length, 20);
    z.writeUInt32LE(d.length, 24);
    z.writeUInt16LE(n.length, 28);
    z.writeUInt32LE(offset, 42);
    local.push(h, n, d);
    central.push(z, n);
    offset += 30 + n.length + d.length;
  }
  let cd = Buffer.concat(central),
    e = Buffer.alloc(22),
    count = Object.keys(entries).length;
  e.writeUInt32LE(0x06054b50, 0);
  e.writeUInt16LE(count, 8);
  e.writeUInt16LE(count, 10);
  e.writeUInt32LE(cd.length, 12);
  e.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, cd, e]);
}
const put = (f, t) => (
  fs.mkdirSync(p.dirname(f), { recursive: true }),
  fs.writeFileSync(f, t)
);
module.exports = { launcherDb, makeZip, put };
