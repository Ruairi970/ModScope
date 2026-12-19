// Lighter scan results: slim Definitions rows with ids that still match the full
// evidence, a pruned hash cache, and Optimise reusing the scan's stored hashes.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("fs"),
  { join: j } = require("path");
const { DatabaseSync } = require("node:sqlite");
const { scan } = require("../core/scan");
const { collector, slim } = require("../core/evidence");
const walk = require("../core/optimise/walk");
const fixture = require("./fixture");

const row = (i, val, extra = {}) => ({
  ck3: true,
  key: "trait/brave",
  kind: "record",
  line: 3,
  val,
  sample: "sample " + val.slice(0, 4),
  i,
  file: "common/traits/x.txt",
  engine: true,
  archive: false,
  ...extra,
});

test("Definitions rows are slimmed; the originals and the id are not", () => {
  const a = "a".repeat(64),
    b = "b".repeat(64),
    rows = [row(0, a), row(1, a), row(2, b), row(3, b, { key: "trait/other" })];
  const before = JSON.stringify(rows),
    out = slim(rows);
  assert.equal(JSON.stringify(rows), before, "rows are copied, never changed");
  assert.deepEqual(out[0], {
    key: "trait/brave",
    kind: "record",
    line: 3,
    val: "a".repeat(16),
    sample: "sample aaaa",
    i: 0,
    file: "common/traits/x.txt",
  });
  // Same value as an earlier row: no sample and no repeated kind. The key stays.
  assert.deepEqual(out[1], {
    key: "trait/brave",
    line: 3,
    val: "a".repeat(16),
    i: 1,
    file: "common/traits/x.txt",
  });
  assert.equal(out[2].sample, "sample bbbb");
  assert.equal(out[3].key, "trait/other", "a different key is kept");
  // At most four samples per finding.
  const many = Array.from({ length: 9 }, (_, n) =>
    row(n, String(n).repeat(64)),
  );
  assert.equal(slim(many).filter((x) => "sample" in x).length, 4);

  // The id comes from the full rows: a finding whose dropped fields differ
  // gets a different id, the same as before the rows were slimmed.
  const mods = [0, 1].map((i) => ({ path: "/m" + i, enabled: true, pos: i }));
  const ids = (sample) => {
    const c = collector({ id: "1158310" }, mods);
    c.issue(
      "Definitions",
      "Moderate",
      "Competing trait • brave",
      [0, 1],
      "x",
      "f",
      "Moderate",
      [row(0, a, { sample }), row(1, a, { sample })],
    );
    const f = c.summarize().findings[0];
    assert.equal(f.risk, undefined);
    assert.equal(f.game, undefined);
    return f.id;
  };
  assert.notEqual(ids("one"), ids("two"));
});

test("hashes of files no longer in a scanned mod are pruned", async () => {
  const f = fixture(),
    s = await scan(f.g, f.db, true);
  const m = s.mods.find((x) => !x.missing && x.path && fs.existsSync(x.path)),
    gone = j(m.path, "common/gone.txt"),
    other = j(f.root, "elsewhere/kept.txt");
  let db = new DatabaseSync(f.db);
  db.prepare("insert into hashes values(?,?,?)").run(gone, "1|2|3|4", "h");
  db.prepare("insert into hashes values(?,?,?)").run(other, "1|2|3|4", "h");
  const count = db.prepare("select count(*) n from hashes").get().n;
  db.close();
  await scan(f.g, f.db, false);
  db = new DatabaseSync(f.db);
  const has = (x) => !!db.prepare("select 1 from hashes where path=?").get(x);
  assert.equal(has(gone), false, "a file that left its mod folder is dropped");
  assert.equal(has(other), true, "paths outside scanned mods are kept");
  assert.equal(db.prepare("select count(*) n from hashes").get().n, count - 1);
  db.close();
});

test("Optimise reuses the scan's stored hash for an unchanged file", async () => {
  const f = fixture();
  await scan(f.g, f.db, true);
  const db = new DatabaseSync(f.db),
    { path, h } = db.prepare("select path, h from hashes limit 1").get();
  db.close();
  const file = { abs: path, size: fs.statSync(path).size };
  walk.useStore(f.db);
  try {
    const hash = walk.hasher();
    assert.equal(hash(file), h);
    assert.equal(hash.reused, 1);
    // A file the scan never saw is hashed and written back.
    const fresh = j(f.root, "fresh.txt");
    fs.writeFileSync(fresh, "fresh");
    const first = walk.hasher()({ abs: fresh, size: 5 }),
      again = walk.hasher();
    assert.equal(again({ abs: fresh, size: 5 }), first);
    assert.equal(again.reused, 1);
  } finally {
    walk.useStore(null);
  }
});

test("a Files finding keeps the path's original case for display", async () => {
  const f = fixture();
  let s = await scan(f.g, f.db, true);
  const mods = s.mods.filter(
    (x) => !x.missing && x.path && fs.existsSync(x.path),
  );
  f.put(j(mods[0].path, "gfx/Mixed_Case.dds"), "one");
  f.put(j(mods[1].path, "gfx/Mixed_Case.dds"), "two");
  s = await scan(f.g, f.db, true);
  const x = s.findings.find(
    (y) => y.category === "Files" && y.file === "gfx/mixed_case.dds",
  );
  assert.ok(x, "the overlap is found by its lower-case path");
  assert.equal(x.shown, "gfx/Mixed_Case.dds");
});
