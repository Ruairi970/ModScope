// The scan's owner and index lookups (up to 180,000 rows, about 18 MB) stay in
// index.db instead of travelling to the window and back with every job. The scan
// result itself crosses IPC as one JSON string, which Electron moves about twice
// as fast as the same object graph.
const { DatabaseSync } = require("node:sqlite");

function open(dbfile) {
  const db = new DatabaseSync(dbfile);
  db.exec(
    "CREATE TABLE IF NOT EXISTS lookups(game TEXT PRIMARY KEY,time INTEGER,data TEXT)",
  );
  return db;
}
function save(dbfile, dir, s) {
  const db = open(dbfile);
  try {
    db.prepare("insert or replace into lookups values(?,?,?)").run(
      String(dir),
      s.time,
      JSON.stringify({ owners: s.owners || {}, index: s.index || {} }),
    );
  } finally {
    db.close();
  }
}
// The lookups of the scan taken at `time`, or null if that scan is gone.
function load(dbfile, dir, time) {
  const db = open(dbfile);
  try {
    const row = db
      .prepare("select time,data from lookups where game=?")
      .get(String(dir));
    if (!row || row.time !== time) return null;
    return JSON.parse(row.data);
  } finally {
    db.close();
  }
}
// What the window receives after a scan: everything but the lookups, as text.
function ship(s, dbfile, dir) {
  save(dbfile, dir, s);
  const { owners, index, ...rest } = s;
  return JSON.stringify({ ...rest, lookups: "index.db" });
}
// Jobs that need the lookups get them from index.db when the window sent none.
function attach(s, dbfile, dir) {
  if (!s || s.owners || !s.time || !dir) return s;
  const x = load(dbfile, dir, s.time);
  if (x) Object.assign(s, x);
  return s;
}
module.exports = { save, load, ship, attach };
