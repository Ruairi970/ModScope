// Patch Builder. Synthetic fixtures only: no game code runs here.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("fs"),
  os = require("os"),
  p = require("path"),
  { join: j } = p;
const { scan } = require("../core/scan");
const patch = require("../core/patch");
const job = require("../core/patch/job");
const { merge, resolve } = require("../core/patch/merge");
const { statements } = require("../core/patch/ck3");
const { snapshot } = require("../core/patch/util");
const fixture = require("./fixture");

function put(path, t) {
  fs.mkdirSync(p.dirname(path), { recursive: true });
  fs.writeFileSync(path, t);
}
const review = (plan, parent, extra = {}) => ({
  parent,
  selected: plan.ops.filter((x) => x.tier === "Safe").map((x) => x.id),
  inputs: Object.fromEntries(
    plan.ops.map((x) => [x.id, x.inputs.map((i) => i.h)]),
  ),
  choices: {},
  ...extra,
});
const tree = (dir) =>
  [...require("../core/patch/util").walk(dir)]
    .map(([f]) => p.relative(dir, f))
    .sort();

test("three-way merge tiers", () => {
  const v = (x) => ({ norm: x, text: x });
  let base = new Map([
    ["a", v("1")],
    ["b", v("1")],
    ["c", v("1")],
  ]);
  let e = merge(base, [
    {
      mod: "A",
      map: new Map([
        ["a", v("2")],
        ["b", v("1")],
        ["c", v("3")],
      ]),
    },
    {
      mod: "B",
      map: new Map([
        ["a", v("1")],
        ["b", v("1")],
        ["c", v("4")],
        ["d", v("9")],
      ]),
    },
  ]);
  let by = Object.fromEntries(e.map((x) => [x.key, x.state]));
  assert.deepEqual(by, {
    a: "single",
    b: "unchanged",
    c: "conflict",
    d: "single",
  });
  assert.throws(() => resolve(e), /Choose a value for c/);
  let out = resolve(e, { c: "B" });
  assert.deepEqual(
    out.map((x) => x.key + "=" + x.value.text),
    ["a=2", "b=1", "c=4", "d=9"],
  );
  // A removal is never automatic.
  let r = merge(base, [
    {
      mod: "A",
      map: new Map([
        ["a", v("1")],
        ["b", v("1")],
      ]),
    },
    { mod: "B", map: base },
  ]);
  assert.equal(r.find((x) => x.key === "c").state, "removal");
  // Without a base, absence means untouched.
  let n = merge(null, [
    { mod: "A", map: new Map([["x", v("1")]]) },
    { mod: "B", map: new Map([["y", v("2")]]) },
  ]);
  assert.deepEqual(
    n.map((x) => x.state),
    ["single", "single"],
  );
});

test("random disjoint edits are always Safe and complete", () => {
  const v = (x) => ({ norm: String(x), text: String(x) });
  for (let run = 0; run < 200; run++) {
    let base = new Map(Array.from({ length: 12 }, (_, i) => ["k" + i, v(0)]));
    let a = new Map(base),
      b = new Map(base);
    for (let i = 0; i < 12; i++) {
      let r = Math.random();
      if (r < 0.3) a.set("k" + i, v("a" + run));
      else if (r < 0.6) b.set("k" + i, v("b" + run));
    }
    let e = merge(base, [
      { mod: "A", map: a },
      { mod: "B", map: b },
    ]);
    assert.ok(e.every((x) => !["conflict", "removal"].includes(x.state)));
    let out = new Map(resolve(e).map((x) => [x.key, x.value.norm]));
    for (let [k, x] of a) if (x.norm !== "0") assert.equal(out.get(k), x.norm);
    for (let [k, x] of b) if (x.norm !== "0") assert.equal(out.get(k), x.norm);
    // Overlapping different edits are never Safe.
    a.set("k0", v("A"));
    b.set("k0", v("B"));
    assert.equal(
      merge(base, [
        { mod: "A", map: a },
        { mod: "B", map: b },
      ])[0].state,
      "conflict",
    );
  }
});

test("script statements keep exact spans and refuse unknown shapes", () => {
  let t =
    "# c\n@x = 5\nbrave = {\n  a = 1 # note\n  b = { c = d }\n}\ncraven = yes\n";
  let s = statements(t);
  assert.deepEqual(
    s.map((x) => x.key),
    ["@x", "brave", "craven"],
  );
  assert.equal(
    t.slice(s[1].start, s[1].end),
    "brave = {\n  a = 1 # note\n  b = { c = d }\n}",
  );
  assert.equal(
    statements("brave = { a = 1 }")[0].norm,
    statements("brave={a=1 #x\n}")[0].norm,
  );
  assert.throws(() => statements("{ a = 1 }"), /without a key|brace/);
  assert.throws(() => statements("a = {"), /Unclosed/);
});

function ck3Library() {
  let t = fixture();
  // Mod 2 has no replace_path here, so the game's copies act as the merge base.
  put(
    j(t.content, "2/descriptor.mod"),
    'name="Kingdom 2"\nremote_file_id="2"\n',
  );
  put(
    j(t.dir, "game/common/traits/00_traits.txt"),
    "brave = {\n\tvalue = 1\n}\ncraven = {\n\tvalue = 1\n}\n",
  );
  put(
    j(t.content, "1/common/traits/00_traits.txt"),
    "brave = {\n\tvalue = 2 # braver\n}\ncraven = {\n\tvalue = 1\n}\n",
  );
  put(
    j(t.content, "3/common/traits/00_traits.txt"),
    "brave = { value = 1 }\ncraven = {\n\tvalue = 5\n}\nnew_trait = { value = 9 }\n",
  );
  put(
    j(t.dir, "game/common/defines/00_defines.txt"),
    "NGame = {\n\tA = 1\n\tB = 2\n}\n",
  );
  put(
    j(t.content, "1/common/defines/00_defines.txt"),
    "NGame = {\n\tA = 5\n\tB = 2\n}\n",
  );
  put(
    j(t.content, "3/common/defines/00_defines.txt"),
    "NGame = {\n\tA = 1\n\tB = 7\n}\n",
  );
  put(
    j(t.content, "1/localization/english/kingdom_l_english.yml"),
    '\uFEFFl_english:\n one:0 "One"\n',
  );
  put(
    j(t.content, "3/localization/english/kingdom_l_english.yml"),
    '\uFEFFl_english:\n three:0 "Three"\n',
  );
  put(j(t.content, "1/gui/window.gui"), "a = 1");
  put(j(t.content, "3/gui/window.gui"), "a = 2");
  return t;
}

test("CK3 plan, build, verify, status and removal", async () => {
  let t = ck3Library();
  let s = await scan(t.g, t.db);
  let plan = patch.plan(s, t.g);
  assert.equal(plan.game, "ck3");
  let by = Object.fromEntries(plan.ops.map((x) => [x.target, x]));
  assert.equal(by["common/traits/00_traits.txt"].tier, "Safe");
  assert.equal(by["common/defines/00_defines.txt"].tier, "Safe");
  // Mod 3's copy lacks "one", which mod 1 has. CK3 reads only the last copy, so the
  // drop may be deliberate (a compatch emptying a file): the user decides.
  let locOp = by["localization/english/kingdom_l_english.yml"];
  assert.equal(locOp.tier, "Assisted");
  assert.deepEqual(
    locOp.choices.map((c) => c.key),
    ["one"],
  );
  // common/a.txt: three mods disagree on one value with no base reachable.
  assert.equal(by["common/a.txt"].tier, "Assisted");
  assert.equal(by["common/a.txt"].choices[0].key, "test");
  assert.ok(
    plan.report.some(
      (x) => x.target === "gui/window.gui" && x.tier === "Report only",
    ),
  );

  let before = ["1", "2", "3"].map((id) => snapshot(j(t.content, id)).digest);
  let out = fs.mkdtempSync(j(os.tmpdir(), "ms-out-"));
  // The destination guard refuses mod, game and launcher folders.
  for (let bad of [j(t.content, "1"), t.content, t.dir, t.user])
    await assert.rejects(
      job.build(s, t.g, review(plan, bad), t.db),
      /outside your mods/,
    );

  let assisted = by["common/a.txt"];
  let r = await job.build(
    s,
    t.g,
    review(plan, out, {
      selected: [
        ...plan.ops.filter((x) => x.tier === "Safe").map((x) => x.id),
        assisted.id,
        locOp.id,
      ],
      choices: {
        [assisted.id]: { test: "1" },
        [locOp.id]: { one: "1" },
      },
    }),
    t.db,
  );
  assert.ok(r.ok, JSON.stringify(r.checks, null, 1));
  assert.ok(r.checks.some((c) => c.name === "Patch wins its files" && c.ok));
  assert.ok(r.checks.some((c) => c.name === "Source mods untouched" && c.ok));
  let traits = fs.readFileSync(j(r.dir, "common/traits/00_traits.txt"), "utf8");
  assert.match(traits, /value = 2 # braver/);
  assert.match(traits, /value = 5/);
  assert.match(traits, /new_trait = \{ value = 9 \}/);
  let defines = fs.readFileSync(
    j(r.dir, "common/defines/00_defines.txt"),
    "utf8",
  );
  assert.match(defines, /A = 5/);
  assert.match(defines, /B = 7/);
  let loc = fs.readFileSync(
    j(r.dir, "localization/english/kingdom_l_english.yml"),
    "utf8",
  );
  assert.ok(loc.startsWith("\uFEFFl_english:"));
  assert.match(loc, /one:0 "One"/);
  assert.match(loc, /three:0 "Three"/);
  assert.match(fs.readFileSync(j(r.dir, "common/a.txt"), "utf8"), /test = 1/);
  assert.ok(fs.existsSync(j(r.dir, "descriptor.mod")));
  assert.ok(fs.existsSync(j(r.stage, "modscope_compatibility_patch.mod")));
  // Isolation: every source mod is byte-for-byte as before.
  assert.deepEqual(
    ["1", "2", "3"].map((id) => snapshot(j(t.content, id)).digest),
    before,
  );

  let [st] = patch.status(s, [r.dir]);
  assert.equal(st.state, "Current", st.reasons.join("; "));
  // A Workshop update to an input marks the patch stale.
  put(
    j(t.content, "3/common/traits/00_traits.txt"),
    "craven = { value = 6 }\n",
  );
  [st] = patch.status(s, [r.dir]);
  assert.equal(st.state, "Stale");
  assert.ok(st.reasons.some((x) => /Kingdom 3 changed common\/traits/.test(x)));
  // Hand edits block removal; restoring the file allows it.
  let readme = j(r.dir, "README.txt"),
    text = fs.readFileSync(readme, "utf8");
  fs.appendFileSync(readme, "edited");
  assert.equal(patch.status(s, [r.dir])[0].state, "Edited");
  assert.throws(() => patch.remove(r.dir), /changed after the build/);
  fs.writeFileSync(readme, text);
  patch.remove(r.dir);
  assert.ok(!fs.existsSync(r.stage), "staging folder removed");
  assert.deepEqual(fs.readdirSync(out), []);
});

test("CK3 build refuses files changed after review", async () => {
  let t = ck3Library();
  let s = await scan(t.g, t.db);
  let plan = patch.plan(s, t.g);
  put(j(t.content, "1/common/traits/00_traits.txt"), "brave = { value = 3 }\n");
  let out = fs.mkdtempSync(j(os.tmpdir(), "ms-out-"));
  await assert.rejects(
    job.build(s, t.g, review(plan, out, { rescan: false }), t.db),
    /changed since you reviewed/,
  );
  assert.deepEqual(fs.readdirSync(out), []);
});

test("CK3 skips files already combined by the last mod and honours replace_path", async () => {
  let t = fixture();
  // Mod 3 loads last and already includes mod 1's change: nothing to do.
  put(
    j(t.content, "2/descriptor.mod"),
    'name="Kingdom 2"\nremote_file_id="2"\n',
  );
  put(j(t.dir, "game/events/x.txt"), "namespace = x\nx.1 = { a = 1 }\n");
  put(j(t.content, "1/events/x.txt"), "namespace = x\nx.1 = { a = 2 }\n");
  put(
    j(t.content, "3/events/x.txt"),
    "namespace = x\nx.1 = {\n\ta = 2\n}\nx.2 = { b = 1 }\n",
  );
  let s = await scan(t.g, t.db);
  let plan = patch.plan(s, t.g);
  assert.ok(!plan.ops.some((x) => x.target === "events/x.txt"));
  assert.ok(
    plan.report.some(
      (x) => x.target === "events/x.txt" && x.tier === "Resolved",
    ),
  );
  // Original fixture: mod 2 replaces "common", so the game copy is not a base.
  let u = fixture();
  let s2 = await scan(u.g, u.db);
  let op = patch.plan(s2, u.g).ops.find((x) => x.target === "common/a.txt");
  assert.equal(op.base, null);
});

function rimLibrary() {
  let root = fs.mkdtempSync(j(os.tmpdir(), "ms-rw-")),
    lib = j(root, "steamapps"),
    dir = j(lib, "common/RimWorld"),
    user = j(root, "user"),
    content = j(lib, "workshop/content/294100");
  put(j(dir, "Version.txt"), "1.5.4104 rev1");
  const about = (d, name, id) =>
    put(
      j(d, "About/About.xml"),
      `<ModMetaData><name>${name}</name><packageId>${id}</packageId><supportedVersions><li>1.5</li></supportedVersions></ModMetaData>`,
    );
  const def = (body) =>
    `<Defs><ThingDef ParentName="BaseGun"><defName>Gun_Test</defName>${body}</ThingDef></Defs>`;
  about(j(dir, "Data/Core"), "Core", "ludeon.rimworld");
  put(
    j(dir, "Data/Core/Defs/Guns.xml"),
    def(
      "<label>gun</label><statBases><Mass>2</Mass></statBases><range>20</range>",
    ),
  );
  about(j(content, "11"), "Better Labels", "a.labels");
  put(
    j(content, "11/Defs/Guns.xml"),
    def(
      "<label>fine gun</label><statBases><Mass>2</Mass></statBases><range>20</range>",
    ),
  );
  about(j(content, "12"), "Longer Range", "b.range");
  put(
    j(content, "12/Defs/Guns.xml"),
    def(
      "<label>gun</label><statBases><Mass>2</Mass></statBases><range>30</range><tags><li>x</li></tags>",
    ),
  );
  put(
    j(user, "Config/ModsConfig.xml"),
    "<ModsConfigData><activeMods><li>ludeon.rimworld</li><li>a.labels</li><li>b.range</li></activeMods></ModsConfigData>",
  );
  return {
    root,
    content,
    g: { id: "294100", name: "RimWorld", lib, dir, user, version: "1.5.4104" },
    db: j(root, "index.db"),
  };
}

test("RimWorld Def merge emits conditional patch operations", async () => {
  let t = rimLibrary();
  let s = await scan(t.g, t.db);
  let plan = patch.plan(s, t.g);
  let op = plan.ops.find((x) => x.target === "def/ThingDef/Gun_Test");
  assert.ok(op, JSON.stringify(plan.report));
  assert.equal(op.tier, "Safe");
  let out = fs.mkdtempSync(j(os.tmpdir(), "ms-out-"));
  let r = await job.build(s, t.g, review(plan, out), t.db);
  assert.ok(r.ok, JSON.stringify(r.checks, null, 1));
  assert.ok(
    r.checks.some((c) => /No-op without its mods/.test(c.name) && c.ok),
  );
  let xml = fs.readFileSync(
    j(r.dir, "Patches/ModScope_Compatibility.xml"),
    "utf8",
  );
  assert.match(xml, /PatchOperationFindMod/);
  assert.match(xml, /<li>Better Labels<\/li>/);
  assert.match(xml, /<label>fine gun<\/label>/);
  assert.match(
    fs.readFileSync(j(r.dir, "About/About.xml"), "utf8"),
    /<li>b\.range<\/li>/,
  );
  assert.deepEqual(
    tree(r.dir),
    [
      "About/About.xml",
      "Patches/ModScope_Compatibility.xml",
      "README.txt",
      "modscope-patch.json",
    ]
      .map((x) => x.split("/").join(p.sep))
      .sort(),
  );
  patch.remove(r.dir);
});

test("RimWorld Defs targeted by another mod's patch are Report only", async () => {
  let t = rimLibrary();
  put(
    j(t.content, "12/Patches/p.xml"),
    '<Patch><Operation Class="PatchOperationReplace"><xpath>Defs/ThingDef[defName="Gun_Test"]/range</xpath><value><range>40</range></value></Operation></Patch>',
  );
  let s = await scan(t.g, t.db);
  let plan = patch.plan(s, t.g);
  assert.ok(!plan.ops.length);
  assert.match(plan.report[0].reason, /patch targets this Def/);
});

test("XCOM 2 setting conflicts are Assisted and checked after launch", async () => {
  let root = fs.mkdtempSync(j(os.tmpdir(), "ms-x2-")),
    dir = j(root, "XCOM 2"),
    user = j(root, "user"),
    mods = j(dir, "XCom2-WarOfTheChosen/XComGame/Mods");
  for (let [name, v] of [
    ["ModA", "5"],
    ["ModB", "8"],
  ]) {
    put(
      j(mods, name, name + ".XComMod"),
      "[mod]\npublishedFileId=0\nTitle=" + name + "\nRequiresXPack=true\n",
    );
    put(
      j(mods, name, "Config/XComGameData.ini"),
      "[XComGame.X2StrategyGameRulesetDataStructures]\nStartingSupplies=" +
        v +
        "\n",
    );
  }
  put(
    j(user, "XComGame/Config/XComModOptions.ini"),
    "[Engine.XComModOptions]\nActiveMods=ModA\nActiveMods=ModB\n",
  );
  let g = { id: "268500", name: "XCOM 2", dir, user, wotc: true },
    db = j(root, "index.db");
  let s = await scan(g, db);
  let plan = patch.plan(s, g);
  let op = plan.ops[0];
  assert.equal(op?.tier, "Assisted", JSON.stringify(plan.report));
  let out = fs.mkdtempSync(j(os.tmpdir(), "ms-out-"));
  let rv = review(plan, out, { selected: [op.id] });
  await assert.rejects(job.build(s, g, rv, db), /Choose a value/);
  rv.choices = { [op.id]: { [op.choices[0].key]: "ModB" } };
  let r = await job.build(s, g, rv, db);
  assert.ok(r.ok, JSON.stringify(r.checks, null, 1));
  assert.match(
    fs.readFileSync(j(r.dir, "Config/XComGameData.ini"), "utf8"),
    /StartingSupplies=8/,
  );
  assert.ok(fs.existsSync(j(r.dir, "ModScopeCompatibilityPatch.XComMod")));
  let [st] = patch.status(s, [r.dir]);
  assert.equal(st.outcome[0].state, "Not checked");
  put(
    j(user, "XComGame/Config/XComGameData.ini"),
    "[XComGame.X2StrategyGameRulesetDataStructures]\nStartingSupplies=5\n",
  );
  [st] = patch.status(s, [r.dir]);
  assert.equal(st.outcome[0].state, "Overridden");
  patch.remove(r.dir);
});

test("XCOM 2 plans predict the current value and patch placement from mod folders", async () => {
  let root = fs.mkdtempSync(j(os.tmpdir(), "ms-x2o-")),
    dir = j(root, "XCOM 2"),
    user = j(root, "user"),
    mods = j(dir, "XCom2-WarOfTheChosen/XComGame/Mods");
  // ModB is listed first in ActiveMods but its folder sorts last, so it wins.
  for (let [name, v] of [
    ["ModB", "8"],
    ["ModA", "5"],
  ]) {
    put(
      j(mods, name, name + ".XComMod"),
      "[mod]\npublishedFileId=0\nTitle=" + name + "\nRequiresXPack=true\n",
    );
    put(
      j(mods, name, "Config/XComGameData.ini"),
      "[XComGame.X2StrategyGameRulesetDataStructures]\nStartingSupplies=" +
        v +
        "\n",
    );
  }
  put(
    j(user, "XComGame/Config/XComModOptions.ini"),
    "[Engine.XComModOptions]\nActiveMods=ModB\nActiveMods=ModA\n",
  );
  put(
    j(user, "XComGame/Config/XComEngine.ini"),
    "[Engine.DownloadableContentEnumerator]\nModRootDirs=..\\..\\XComGame\\Mods\\\n",
  );
  let g = { id: "268500", name: "XCOM 2", dir, user, wotc: true };
  let s = await scan(g, j(root, "index.db"));
  let op = patch.plan(s, g).ops[0];
  assert.equal(op.tier, "Assisted");
  assert.equal(op.order.winner, "ModB");
  assert.deepEqual(
    op.inputs.map((x) => x.name),
    ["ModA", "ModB"],
  );
  let cur = op.choices[0].options.find((o) => o.current);
  assert.deepEqual(cur.mods, ["ModB"]);
  assert.match(
    op.warnings[0],
    /ModB loads last of these, so the game uses 8 now/,
  );
  assert.match(op.warnings[1], /Put the patch folder in/);
});

test("unsupported games plan nothing", () => {
  assert.deepEqual(
    patch.plan({ gameId: "489830", mods: [], findings: [] }, {}).supported,
    false,
  );
});

test("the destination guard allows the folder beside a ModScope-built mod", () => {
  const { guard } = require("../core/patch/util");
  let root = fs.mkdtempSync(j(os.tmpdir(), "ms-guard-")),
    out = j(root, "out"),
    built = j(out, "ModScope-Patch-x"),
    lib = j(root, "lib"),
    mod = j(lib, "real");
  put(
    j(built, "modscope-patch.json"),
    JSON.stringify({
      tool: "ModScope",
      kind: "compatibility-patch",
      files: [],
    }),
  );
  put(j(mod, "descriptor.mod"), 'name="Real"');
  // A forged manifest does not count.
  put(j(lib, "fake", "modscope-patch.json"), JSON.stringify({ tool: "x" }));
  let s = {
    mods: [{ path: built }, { path: mod }, { path: j(lib, "fake") }],
  };
  assert.equal(guard(out, s, {}), fs.realpathSync.native(out));
  assert.throws(() => guard(built, s, {}), /outside your mods/);
  assert.throws(() => guard(lib, s, {}), /outside your mods/);
  fs.rmSync(root, { recursive: true });
});

test("a cancelled patch build is cleaned up by the next one; failed removal is reported", () => {
  const build = require("../core/patch/build");
  let root = fs.mkdtempSync(j(os.tmpdir(), "ms-pcancel-")),
    cancelled = j(root, "ModScope-Patch-abc"),
    done = j(root, "ModScope-Patch-def");
  put(j(cancelled, build.MARK), "x");
  put(j(cancelled, "ModScope-Compatibility-Patch/common/a.txt"), "half");
  put(j(done, "ModScope-Compatibility-Patch/README.txt"), "kept");
  assert.deepEqual(build.cleanup(root), [cancelled]);
  assert.ok(fs.existsSync(j(done, "ModScope-Compatibility-Patch/README.txt")));
  // A failed patch that cannot be removed keeps its failed checks in the report.
  let dir = j(done, "ModScope-Compatibility-Patch");
  put(
    j(dir, "modscope-patch.json"),
    JSON.stringify({
      tool: "ModScope",
      kind: "compatibility-patch",
      files: [{ path: "README.txt", h: "0".repeat(64) }],
    }),
  );
  let checks = job.discard({
    dir,
    stage: done,
    checks: [{ name: "Patch wins its files", ok: false, detail: "x" }],
  });
  assert.deepEqual(
    checks.map((c) => c.name),
    ["Patch wins its files", "Remove failed patch"],
  );
  // A patch inside a Steam library is never removed.
  let shared = j(root, "steamapps/workshop/content/1158310/9/P");
  fs.cpSync(dir, shared, { recursive: true });
  assert.throws(() => patch.remove(shared), /inside a Steam library/);
  fs.rmSync(root, { recursive: true });
});

test("a skipped rescan is not reported as a pass", async () => {
  const { rescan } = require("../core/patch/verify");
  let [c] = await rescan(
    { mods: [{ enabled: true, path: "/x" }] },
    {},
    null,
    {},
  );
  assert.equal(c.ok, false);
  assert.equal(c.skipped, true);
});
