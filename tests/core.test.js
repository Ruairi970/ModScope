const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("fs"),
  { join: j } = require("path");
const fixture = require("./fixture"),
  { scan } = require("../core/scan"),
  { discover, kv } = require("../core/discovery"),
  { diagnose, saveInfo } = require("../core/diagnostics"),
  { validate } = require("../core/graph"),
  { createLab, answer, snapshot, changes } = require("../ui/lab");
test("multiple libraries, nested and malformed VDF", () => {
  let { root, dir } = fixture();
  assert.equal(discover([root]).games.find((x) => x.dir === dir).build, "42");
  assert.throws(() => kv("a {"));
  assert.equal(kv('a {b "foo bar"}').a.b, "foo bar");
});
test("CK3 missing workshop, order, paths, semantic overlaps, replacement and weak references", async () => {
  let { g, db } = fixture(),
    s = await scan(g, db);
  assert.equal(s.mods.length, 4);
  assert.equal(s.mods[3].missing, true);
  assert.equal(s.mods[0].name, "Kingdom 2");
  assert.deepEqual(s.mods[0].needs, [1]);
  assert.equal(s.order.result[0], 1);
  for (let x of [
    "Dependency",
    "Order",
    "Replacement",
    "Definitions",
    "Files",
    "References",
  ])
    assert.ok(
      s.findings.some((f) => f.category === x),
      x,
    );
  for (let x of [
    "Identical bytes",
    "Different content",
    "royal.101",
    "absent_trait",
  ])
    assert.ok(
      s.findings.some((f) => f.title.includes(x)),
      x,
    );
});
test("cached and forced verification, snapshot diff, manual checklist reload", async () => {
  let { g, db, put, content } = fixture(),
    s = await scan(g, db),
    a = snapshot(s);
  assert.equal((await scan(g, db)).cached, s.count);
  put(j(content, "1/common/a.txt"), "changed file");
  let b = await scan(g, db, true);
  assert.equal(b.cached, 0);
  assert.ok(changes(a, b).some((x) => x.includes("files")));
  g.order = a.mods.filter((x) => x.enabled).map((x) => x.path);
  assert.deepEqual(
    (await scan(g, db)).mods.map((x) => x.enabled),
    s.mods.map((x) => x.enabled),
  );
});
test("log grouping, attribution and streaming", async () => {
  let { g, db, log, put } = fixture(),
    s = await scan(g, db);
  put(log, "[11:00:01] error royal.101\n".repeat(150000));
  let a = await diagnose([log], s);
  assert.equal(a.groups[0].count, 150000);
  assert.equal(a.rank.length, 3);
});
test("corrupt metadata, malformed archive, duplicate IDs, missing requirement and cycle", async () => {
  let { g, db, content, put } = fixture();
  put(
    j(content, "3/descriptor.mod"),
    'name="Third" remote_file_id="1" dependencies={ "absent" }',
  );
  put(
    j(content, "1/descriptor.mod"),
    'name="Kingdom 1" dependencies={ "Kingdom 2" }',
  );
  put(j(content, "1/x.zip"), "invalid");
  put(j(content, "1/x.json"), "{");
  let s = await scan(g, db);
  assert.ok(s.errors.length >= 2);
  assert.equal(s.order.result, null);
  assert.ok(s.findings.some((f) => f.category === "Duplicate"));
  assert.ok(s.findings.some((f) => f.title.includes("absent")));
});
test("reject contradictory rules", () =>
  assert.throws(() =>
    validate(
      ["after", "before"].map((type) => ({
        type,
        game: 1,
        mod: "a",
        other: "b",
      })),
    ),
  ));
for (let [id, f, t, name] of [
  ["268500", "Pack.XComMod", "[mod]\nTitle=Combat", "Combat"],
  ["400750", "mod.info", '{name "Armour"}', "Armour"],
  [
    "294100",
    "About/About.xml",
    "<ModMetaData><name>Garden</name><packageId>abc</packageId></ModMetaData>",
    "Garden",
  ],
  ["108600", "mod.info", "name=Island\nrequire=boat", "Island"],
  [
    "261550",
    "SubModule.xml",
    '<Module><Name value="Castle"/></Module>',
    "Castle",
  ],
  [
    "489830",
    "test.esp",
    Buffer.concat([Buffer.from("TES4"), Buffer.alloc(20)]),
    "test.esp",
  ],
  [
    "377160",
    "test.esp",
    Buffer.concat([Buffer.from("TES4"), Buffer.alloc(20)]),
    "test.esp",
  ],
  ["0", "file.unknown", "data", "Mod"],
])
  test("adapter " + id, async () => {
    let { dir, db, put, root } = fixture(),
      plugin = f.endsWith(".esp"),
      base = plugin ? j(dir, "Data") : j(root, "extra/Mod");
    put(j(base, f), t);
    let s = await scan(
      { dir, id, extra: plugin ? [] : [j(root, "extra")] },
      db,
    );
    assert.equal(s.mods[0].name, name);
    assert.deepEqual(s.errors, []);
  });
test("XCOM base class collisions", async () => {
  let { dir, db, put } = fixture();
  for (let x of ["a", "b"])
    put(
      j(dir, "XComGame/Mods", x, "config/x.ini"),
      '[Engine]\n+ModClassOverrides=(BaseGameClass="Soldier",ModClass="' +
        x +
        '")',
    );
  assert.ok(
    (await scan({ id: "268500", dir }, db)).findings.some((x) =>
      x.title.includes("class/soldier"),
    ),
  );
});
test("RimWorld save metadata is read-only", () => {
  let { log, put } = fixture(),
    t = "<save><meta><modIds><li>lost</li></modIds></meta></save>";
  put(log, t);
  assert.equal(
    saveInfo(log, { mods: [] }, { id: "294100" }).mods[0].status,
    "Missing or external",
  );
  assert.equal(fs.readFileSync(log, "utf8"), t);
});
function fake(n = 20) {
  return {
    mods: Array.from({ length: n }, (_, i) => ({
      name: String(i),
      enabled: true,
      path: String(i),
      needs: i === 7 ? [1] : [],
    })),
    order: { invalid: [] },
    findings: [],
  };
}
for (let set of [[3], [3, 11], [3, 11, 16], [7, 12]])
  test("delta restart " + set, () => {
    let l = createLab(fake(), "Delta", "test");
    for (let i = 0; !l.done && i < 300; i++) {
      l = JSON.parse(JSON.stringify(l));
      if (l.next.includes(7)) assert.ok(l.next.includes(1));
      answer(l, set.every((x) => l.next.includes(x)) ? "Fail" : "Pass");
    }
    assert.ok(l.done);
    assert.deepEqual(l.current, set.includes(7) ? [1, ...set] : set);
  });
test("multiple independent failures and binary", () => {
  let l = createLab(fake(200), "Binary", "boot");
  while (!l.done)
    answer(l, l.next.includes(15) || l.next.includes(130) ? "Fail" : "Pass");
  assert.equal(l.current.length, 1);
});
test("inconclusive retry, baseline failure, intermittent outcomes", () => {
  let l = createLab(fake(), "Delta", "test");
  answer(l, "Inconclusive");
  assert.ok(l.paused);
  answer(l, "Fail");
  assert.match(l.done, /Baseline/);
  l = createLab(fake(), "Repeat", "test");
  for (let i = 0; i < 5; i++) answer(l, i % 2 ? "Pass" : "Fail");
  assert.ok(l.done);
});
test("interrupted worker scan leaves database reusable and launcher unchanged", async () => {
  let f = fixture(),
    config = j(f.user, "dlc_load.json"),
    before = fs.readFileSync(config);
  for (let k = 0; k < 800; k++) f.put(j(f.content, "3", k + ".dat"), "123");
  let w = new (require("worker_threads").Worker)(require.resolve("../worker"), {
    workerData: { op: "scan", g: f.g, db: f.db },
  });
  await new Promise((ok, bad) => {
    w.on("message", (x) => (x.progress ? ok() : bad(Error("No progress"))));
    w.on("error", bad);
  });
  await w.terminate();
  assert.equal((await scan(f.g, f.db)).count, 812);
  assert.deepEqual(fs.readFileSync(config), before);
});
test("bounded ZIP handling and traversal rejection", async () => {
  let f = fixture(),
    file = j(f.root, "a.zip");
  function archive(name) {
    let a = Buffer.alloc(30),
      b = Buffer.alloc(46),
      c = Buffer.alloc(22),
      n = Buffer.from(name);
    a.writeUInt32LE(0x04034b50);
    a.writeUInt16LE(n.length, 26);
    b.writeUInt32LE(0x02014b50);
    b.writeUInt16LE(n.length, 28);
    c.writeUInt32LE(0x06054b50);
    c.writeUInt16LE(1, 8);
    c.writeUInt16LE(1, 10);
    c.writeUInt32LE(46 + n.length, 12);
    c.writeUInt32LE(30 + n.length, 16);
    f.put(file, Buffer.concat([a, n, b, n, c]));
  }
  archive("a.txt");
  let entries = [];
  await require("../core/archive")(file, (k) => entries.push(k));
  assert.deepEqual(entries, ["a.txt"]);
  archive("../outside");
  await assert.rejects(require("../core/archive")(file, () => {}));
});
test("pairwise and regression finish with legal sets", () => {
  for (let mode of ["Pairs", "Regression"]) {
    let s = fake(),
      l = createLab(s, mode, "test", { mods: [] });
    for (let i = 0; i < 100 && !l.done; i++) {
      if (l.next.includes(7)) assert.ok(l.next.includes(1));
      answer(l, l.next.length ? "Fail" : "Pass");
    }
    assert.ok(l.done);
  }
});
test("deduplicated private backup, staging recovery and tamper detection", async () => {
  let f = fixture(),
    s = await scan(f.g, f.db),
    { backup, restore } = require("../core/backup");
  let dir = backup(
      s.mods.filter((x) => !x.missing),
      f.root,
      () => {},
    ),
    dest = restore(dir, f.root, () => {});
  assert.equal(fs.readFileSync(j(dest, "0/common/a.txt"), "utf8"), "test = 2");
  assert.ok(fs.readdirSync(dir).length < 13);
  let blob = fs.readdirSync(dir).find((x) => x.length === 64);
  f.put(j(dir, blob), "bad");
  assert.throws(() => restore(dir, f.root, () => {}), /Corrupt/);
});
test("a failed archive leaves no partial ModScope-Archive folder", async () => {
  let f = fixture(),
    s = await scan(f.g, f.db),
    { backup } = require("../core/backup");
  let mods = s.mods.filter((x) => !x.missing);
  f.put(j(mods[0].path, "common/changed.txt"), "changed after the scan");
  let out = j(f.root, "archives");
  fs.mkdirSync(out);
  assert.throws(() => backup(mods, out, () => {}), /changed source/);
  assert.deepEqual(fs.readdirSync(out), []);
});
test("three way disjoint fields retain engine uncertainty", async () => {
  let f = fixture();
  for (let [root, damage, weight] of [
    [f.dir, 10, 5],
    [j(f.dir, "mods/A"), 15, 5],
    [j(f.dir, "mods/B"), 10, 3],
  ])
    f.put(j(root, "item.json"), JSON.stringify({ damage, weight }));
  let s = await scan({ id: "0", dir: f.dir }, f.db);
  let x = s.findings.find((f) => f.category === "Files");
  assert.deepEqual(
    x.details[0].baseComparison.map((x) => x.change),
    ["Left only", "Right only"],
  );
  assert.match(x.action, /unknown/);
});
test("CK3 base trigger resolves while unknown effect stays weak", async () => {
  let f = fixture();
  // A conversion declaring replace_path=common deliberately suppresses this vanilla trigger.
  f.put(j(f.content, "2/descriptor.mod"), "name=Conversion");
  f.put(
    j(f.dir, "game/common/scripted_triggers/foo.txt"),
    "royal_trigger = { yes = yes }",
  );
  f.put(
    j(f.content, "1/events/new.txt"),
    "foo.4 = { royal_trigger = yes lost_effect = {} }",
  );
  let s = await scan(f.g, f.db);
  assert.ok(s.findings.some((x) => x.title.includes("lost_effect")));
  assert.ok(!s.findings.some((x) => x.title.includes("royal_trigger")));
});
test("XCOM activation operations and multiword title attribution", async () => {
  let f = fixture(),
    folder = j(f.dir, "XComGame/Mods/Pack");
  f.put(j(folder, "Pack.XComMod"), "[mod]\nTitle=Heavy Armour");
  f.put(
    j(f.user, "XComGame/Config/XComModOptions.ini"),
    "[Engine]\n+ActiveMods=Old\n!ActiveMods=ClearArray\n+ActiveMods=Other\n-ActiveMods=Other\n+ActiveMods=Pack",
  );
  let s = await scan({ dir: f.dir, user: f.user, id: "268500" }, f.db);
  assert.equal(s.mods[0].pos, 1);
  f.put(f.log, "Fatal error in Heavy Armour");
  let a = await diagnose([f.log, f.log], s);
  assert.equal(a.rank[0].name, "Heavy Armour");
  assert.equal(a.lines, 1);
});
test("permission and lock errors are surfaced without destroying data", async () => {
  let f = fixture(),
    open = fs.openSync,
    source = j(f.content, "1/common/a.txt");
  try {
    fs.openSync = function (path, ...args) {
      if (path === source) throw Error("EBUSY simulated fixture lock");
      return open(path, ...args);
    };
    let s = await scan(f.g, f.db);
    assert.ok(s.errors.some((e) => e.includes("EBUSY")));
  } finally {
    fs.openSync = open;
  }
  assert.equal(fs.readFileSync(source, "utf8"), "test = 1");
});
test("RimWorld Player.log: the Unity engine version is not the game version", async () => {
  const f = fixture(),
    log = j(f.root, "Player.log");
  f.put(
    log,
    "Mono path[0] = 'C:/RimWorld/RimWorldWin64_Data/Managed'\nInitialize engine version: 2022.3.35f1 (011206c7a712)\nRimWorld 1.5.4104 rev435\nException in Verse.Root: NullReferenceException\n",
  );
  const s = { mods: [], findings: [], gameId: "294100" };
  let a = await diagnose([log], { ...s, version: "1.5.4104" });
  assert.equal(a.sessions[0].version, "1.5.4104");
  assert.ok(!a.groups.some((x) => x.category === "Game version mismatch"));
  a = await diagnose([log], { ...s, version: "1.4.3901" });
  assert.match(
    a.groups.find((x) => x.category === "Game version mismatch").key,
    /game version 1\.5\.4104/,
  );
});
test("CK3 multi-line script errors stay one group per error", async () => {
  const f = fixture(),
    log = j(f.root, "error.log"),
    err = (name, file) =>
      `[14:02:11][jomini_script_system.cpp:271]: Script system error!\n  Error: has_trait trigger [ Invalid trait '${name}' ]\n  Script location: file: ${file} line: 12\n`;
  f.put(
    log,
    err("foo", "common/x.txt") +
      err("bar", "common/y.txt") +
      err("foo", "common/x.txt"),
  );
  let a = await diagnose([log], { mods: [], findings: [] });
  assert.equal(a.groups.length, 2);
  let foo = a.groups.find((x) => /'foo'/.test(x.key));
  assert.equal(foo.count, 2);
  assert.match(foo.key, /Script system error! · Error: has_trait/);
  assert.ok(
    foo.context.some((x) => /Script location: file: common\/x\.txt/.test(x)),
  );
});
test("a bare word such as an XML field name is never a strong log link", async () => {
  const f = fixture(),
    log = j(f.root, "Player.log");
  f.put(log, "Exception reading range for Gun_Revolver\n");
  const s = {
    mods: [{ name: "Weapons", enabled: true }],
    findings: [],
    owners: {
      range: [{ i: 0, role: "definition", file: "defs/guns.xml" }],
      gun_revolver: [{ i: 0, role: "definition", file: "defs/guns.xml" }],
    },
  };
  let [g] = (await diagnose([log], s)).groups;
  const by = (t) => g.matches.find((x) => x.term === t).strength;
  assert.equal(by("range"), "Moderate");
  assert.equal(by("gun_revolver"), "Strong");
});
test("RimWorld: one order finding per pair, old-version wording, no metadata overlap", async () => {
  const f = fixture(),
    dir = j(f.root, "RimWorld"),
    user = j(f.root, "rwuser");
  const about = (path, id, name, extra = "") =>
    f.put(
      j(path, "About/About.xml"),
      `<ModMetaData><packageId>${id}</packageId><name>${name}</name>${extra}</ModMetaData>`,
    );
  about(j(dir, "Data/Core"), "Ludeon.RimWorld", "Core");
  about(
    j(dir, "Mods/Harmony"),
    "brrainz.harmony",
    "Harmony",
    "<supportedVersions><li>1.5</li></supportedVersions>",
  );
  about(
    j(dir, "Mods/CE"),
    "ceteam.combatextended",
    "Combat Extended",
    "<supportedVersions><li>1.2</li><li>1.3</li></supportedVersions><modDependencies><li><packageId>brrainz.harmony</packageId><displayName>Harmony</displayName></li></modDependencies><loadAfter><li>brrainz.harmony</li></loadAfter>",
  );
  for (let m of ["Harmony", "CE"]) {
    f.put(j(dir, "Mods", m, "About/Preview.png"), "same picture");
    f.put(j(dir, "Mods", m, "Defs/same.xml"), "<Defs/>");
  }
  f.put(j(dir, "Version.txt"), "1.5.4104 rev435");
  f.put(
    j(user, "Config/ModsConfig.xml"),
    "<ModsConfigData><activeMods><li>ludeon.rimworld</li><li>ceteam.combatextended</li><li>brrainz.harmony</li></activeMods></ModsConfigData>",
  );
  let s = await scan(
    { id: "294100", name: "RimWorld", dir, user },
    j(f.root, "rw.db"),
  );
  let order = s.findings.filter((x) =>
    /Harmony should precede Combat Extended/.test(x.title),
  );
  assert.equal(order.length, 1);
  let v = s.findings.find((x) => x.category === "Version");
  assert.equal(v.title, "Supports 1.2, 1.3 only; game is 1.5");
  assert.equal(v.severity, "Moderate");
  let same = s.findings.filter((x) => x.title === "Identical bytes");
  assert.ok(!same.some((x) => /about\/preview\.png/.test(x.file)));
  assert.ok(same.some((x) => /defs\/same\.xml/.test(x.file)));
});
