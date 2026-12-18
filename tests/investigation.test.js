const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  p = require("node:path");
const fixture = require("./fixture"),
  { scan } = require("../core/scan"),
  { diagnose } = require("../core/diagnostics");
const T = require("../ui/trials"),
  R = require("../ui/roots");
function make(ctx) {
  const f = fixture();
  ctx.after(() => fs.rmSync(f.root, { recursive: true, force: true }));
  f.g.rules = [
    {
      game: "1158310",
      mod: "1",
      type: "patch",
      other: "3",
      source: "Synthetic declaration",
      otherRange: ">=2.0.0",
    },
  ];
  f.put(
    p.join(f.content, "3", "descriptor.mod"),
    'name="Bridge" version="1.0.0" dependencies={ "Kingdom 1" "Kingdom 2" }',
  );
  f.activate = (...ids) =>
    f.put(
      p.join(f.user, "dlc_load.json"),
      JSON.stringify({ enabled_mods: ids.map((i) => "mod/ugc_" + i + ".mod") }),
    );
  return f;
}
test("CK3 scan to groups • patch parents, version constraint, loose winners and disabling", async (ctx) => {
  const f = make(ctx);
  for (let id of [1, 2, 3])
    for (let path of ["a.dds", "b.dds"])
      f.put(p.join(f.content, String(id), "gfx", path), String(id));
  f.activate(1, 2, 3);
  const s = await scan(f.g, f.db),
    r = R.analyze(s);
  const patch = r.groups.find((g) => g.id.startsWith("patch:"));
  assert.match(patch.support.join(" "), /Version mismatch/);
  assert.match(patch.support.join(" "), /wins 3 loose paths/);
  assert.equal(r.edges.filter((x) => x.type === "overrides").length, 3);
  f.activate(3, 1, 2);
  let early = await scan(f.g, f.db);
  assert.match(
    R.analyze(early)
      .groups.find((x) => x.id.startsWith("patch:"))
      .against.join(" "),
    /precedes/,
  );
  assert.throws(() => T.create(early), /mandatory/);
  f.activate(1, 2);
  assert.match(
    R.analyze(await scan(f.g, f.db)).groups.find((x) =>
      x.id.startsWith("patch:"),
    ).title,
    /Disabled/,
  );
  f.activate(1, 3);
  assert.match(
    R.analyze(await scan(f.g, f.db))
      .groups.find((x) => x.id.startsWith("patch:"))
      .against.join(" "),
    /Disabled requirement/,
  );
});
test("One verified requirement shared by submods • indirect references and changed log relevance", async (ctx) => {
  const f = make(ctx);
  f.activate(1, 2, 3);
  f.put(
    p.join(f.content, "1", "descriptor.mod"),
    'name="Kingdom 1" dependencies={ "Framework" }',
  );
  f.put(f.log, "[12:21:01] error royal.101\n".repeat(5500));
  const s = await scan(f.g, f.db),
    diag = await diagnose([f.log], s);
  const r = R.analyze(s, { diag, symptom: 4 });
  assert.equal(diag.groups[0].count, 5500);
  assert.equal(r.groups[0].id, "requirement:framework");
  assert.ok(r.groups[0].related.length);
  assert.ok(
    r.groups.some((a) => a.logs.length && a.title.includes("royal.101")),
  );
  assert.throws(() => T.create(s));
  f.put(p.join(f.content, "4", "descriptor.mod"), 'name="Framework"');
  f.activate(4, 1, 2, 3);
  const fixed = await scan(f.g, f.db);
  const updated = R.analyze(fixed, { previous: { ...s, groups: r.groups } });
  assert.ok(updated.delta.recheck.length);
  assert.ok(updated.edges.some((x) => x.type === "restores"));
  assert.ok(
    updated.groups.some((x) => x.against.some((y) => y.includes("weakened"))),
  );
});
test("Manual checklist does not override live verification • reorder, content and build changes", async (ctx) => {
  const f = make(ctx);
  f.activate(1, 2, 3);
  const s = await scan(f.g, f.db);
  f.activate(2, 1, 3);
  const changed = await scan(f.g, f.db);
  const check = T.verify(s, changed, [0, 1, 2]);
  assert.equal(check.status, "Mismatch");
  assert.ok(check.configs);
  f.activate(1, 2, 3);
  const manifest = p.join(f.lib, "appmanifest_1158310.acf");
  f.put(manifest, fs.readFileSync(manifest, "utf8").replace('"42"', '"43"'));
  const build = await scan(f.g, f.db);
  assert.equal(T.verify(s, build, [0, 1, 2]).status, "Invalidated");
});
test("Wrong answer rewind and pause preserve physical configuration, history and verification boundary", async (ctx) => {
  const f = make(ctx);
  f.activate(1, 2, 3);
  const s = await scan(f.g, f.db),
    t = T.create(s, [0]);
  function outcome(x) {
    t.verification = "Manually confirmed";
    T.record(t, x);
  }
  outcome("Fail");
  outcome("Inconclusive");
  assert.equal(t.paused, true);
  assert.deepEqual(T.plan(t).ids, [0]);
  t.paused = false;
  outcome("Pass");
  const next = T.plan(t);
  T.revise(t, 2);
  assert.deepEqual(t.last, [0]);
  assert.equal(t.verification, "Unverified");
  outcome("Pass");
  assert.deepEqual(T.plan(t).ids, next.ids);
  assert.equal(t.audit.length, 1);
});
