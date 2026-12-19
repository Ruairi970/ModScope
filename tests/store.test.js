// The scan's owner/index lookups stay in index.db (core/store.js) and are read
// back for log analysis and Tick Lab, so they never cross IPC.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const { join: j } = require("path");
const { scan } = require("../core/scan");
const { diagnose } = require("../core/diagnostics");
const store = require("../core/store");
const fixture = require("./fixture");

test("the shipped scan has no lookups; jobs get the same ones back", async () => {
  const f = fixture(),
    s = await scan(f.g, f.db),
    shipped = JSON.parse(store.ship(s, f.db, f.g.dir));
  assert.equal(shipped.owners, undefined);
  assert.equal(shipped.index, undefined);
  assert.equal(shipped.findings.length, s.findings.length);
  store.attach(shipped, f.db, f.g.dir);
  assert.deepEqual(shipped.owners, JSON.parse(JSON.stringify(s.owners)));
  assert.deepEqual(shipped.index, JSON.parse(JSON.stringify(s.index)));
  // Log analysis gives the same answer from the slim payload.
  f.put(f.log, "[11:00:01] error royal.101\n");
  const slim = {
    time: s.time,
    mods: s.mods,
    findings: s.findings.filter((x) => x.category === "References"),
    gameId: s.gameId,
  };
  store.attach(slim, f.db, f.g.dir);
  const a = await diagnose([f.log], s),
    b = await diagnose([f.log], slim);
  assert.deepEqual(
    b.groups.map((x) => x.matches),
    a.groups.map((x) => x.matches),
  );
  // A newer scan replaces them; an older scan's time finds none.
  assert.equal(store.load(f.db, f.g.dir, s.time - 1), null);
  assert.equal(store.load(f.db, j(f.root, "other"), s.time), null);
});
