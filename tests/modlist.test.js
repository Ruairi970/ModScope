// Mod list backups and quick test switching (core/modlist). Synthetic fixtures only.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("fs"),
  os = require("os"),
  p = require("path"),
  { join: j } = p;
const { scan } = require("../core/scan");
const ml = require("../core/modlist");
const fixture = require("./fixture");

function put(path, t) {
  fs.mkdirSync(p.dirname(path), { recursive: true });
  fs.writeFileSync(path, t);
}
const tmp = () => fs.mkdtempSync(j(os.tmpdir(), "ms-ml-"));
const enabled = (s) => s.mods.filter((m) => m.enabled).map((m) => m.name);
const by = (s, name) => s.mods.findIndex((m) => m.name === name);

test("CK3: turn mods off, back up first, restore exactly", async () => {
  const f = fixture(),
    data = tmp(),
    file = j(f.user, "dlc_load.json"),
    original = fs.readFileSync(file);
  let s = await scan(f.g, f.db);
  assert.deepEqual(enabled(s), ["Kingdom 2", "Kingdom 1", "Kingdom 3"]);
  let l = ml.list(f.g, data, s);
  assert.equal(l.writable, true);
  assert.deepEqual(
    l.mods.map((i) => s.mods[i].name),
    ["Kingdom 2", "Kingdom 1", "Kingdom 3"],
  );
  // Keep Kingdom 1 and 3 only.
  let r = ml.apply(f.g, data, s, {
    ids: [by(s, "Kingdom 1"), by(s, "Kingdom 3")],
    base: l.sha,
    label: "Test",
  });
  assert.deepEqual(r.entries, ["mod/ugc_1.mod", "mod/ugc_3.mod"]);
  let s2 = await scan(f.g, f.db);
  assert.deepEqual(enabled(s2), ["Kingdom 1", "Kingdom 3"]);
  let after = ml.list(f.g, data, s2);
  assert.equal(after.backups.length, 1);
  assert.equal(after.backups[0].off, 0);
  assert.equal(after.backups[0].on, 1);
  // A stale base is refused and nothing changes.
  assert.throws(
    () => ml.apply(f.g, data, s2, { ids: [], base: l.sha }),
    /changed since/,
  );
  let res = ml.restore(f.g, data, s2, { id: r.backup });
  assert.deepEqual(fs.readFileSync(file), original);
  // The list before restoring was saved too, so restore can be undone.
  assert.equal(ml.list(f.g, data, s2).backups.length, 2);
  assert.ok(res.backup);
  assert.equal(ml.restore(f.g, data, s2, { id: r.backup }).unchanged, true);
});

test("CK3: enabling a mod not in the list uses its .mod file, other keys kept", async () => {
  const f = fixture(),
    data = tmp(),
    file = j(f.user, "dlc_load.json");
  fs.writeFileSync(
    file,
    JSON.stringify({
      disabled_dlcs: ["dlc/x"],
      enabled_mods: ["mod/ugc_1.mod"],
    }),
  );
  let s = await scan(f.g, f.db);
  ml.apply(f.g, data, s, {
    ids: [by(s, "Kingdom 1"), by(s, "Kingdom 2")],
  });
  let o = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.deepEqual(o.disabled_dlcs, ["dlc/x"]);
  assert.deepEqual(o.enabled_mods, ["mod/ugc_1.mod", "mod/ugc_2.mod"]);
});

test("RimWorld: Core and unknown entries stay, other tags kept", async () => {
  const root = tmp(),
    dir = j(root, "game"),
    user = j(root, "user"),
    data = tmp(),
    db = j(root, "index.db");
  const about = (path, id, name) =>
    put(
      j(path, "About/About.xml"),
      `<ModMetaData><packageId>${id}</packageId><name>${name}</name></ModMetaData>`,
    );
  about(j(dir, "Data/Core"), "Ludeon.RimWorld", "Core");
  about(j(dir, "Mods/A"), "author.a", "Mod A");
  about(j(dir, "Mods/B"), "author.b", "Mod B");
  put(j(dir, "Version.txt"), "1.5.4104 rev435");
  const file = j(user, "Config/ModsConfig.xml");
  put(
    file,
    '<?xml version="1.0" encoding="utf-8"?>\r\n<ModsConfigData>\r\n  <version>1.5</version>\r\n  <activeMods>\r\n    <li>ludeon.rimworld</li>\r\n    <li>someone.unindexed</li>\r\n    <li>author.a</li>\r\n    <li>author.b</li>\r\n  </activeMods>\r\n  <knownExpansions>\r\n    <li>ludeon.rimworld.royalty</li>\r\n  </knownExpansions>\r\n</ModsConfigData>\r\n',
  );
  const g = { id: "294100", name: "RimWorld", dir, user };
  let s = await scan(g, db);
  let l = ml.list(g, data, s);
  assert.equal(l.writable, true);
  assert.equal(l.mods[1], null);
  let keep = l.mods.filter((i) => i != null && s.mods[i].name !== "Mod A");
  ml.apply(g, data, s, { ids: keep, base: l.sha });
  let t = fs.readFileSync(file, "utf8");
  assert.match(t, /<knownExpansions>\r\n    <li>ludeon.rimworld.royalty/);
  assert.ok(!/author\.a/.test(t));
  assert.match(
    t,
    /<activeMods>\r\n    <li>ludeon.rimworld<\/li>\r\n    <li>someone.unindexed<\/li>\r\n    <li>author.b<\/li>\r\n  <\/activeMods>/,
  );
  let s2 = await scan(g, db);
  assert.deepEqual(enabled(s2), ["Core", "Mod B"]);
});

test("XCOM 2: ActiveMods lines rewritten in place, other settings kept", async () => {
  const root = tmp(),
    dir = j(root, "game"),
    user = j(root, "user"),
    data = tmp(),
    db = j(root, "index.db");
  for (let n of ["Alpha", "Beta", "Gamma"])
    put(j(dir, "XComGame/Mods", n, n + ".XComMod"), "[mod]\nTitle=" + n);
  const file = j(user, "XComGame/Config/XComModOptions.ini");
  put(
    file,
    '[Engine.XComModOptions]\r\nActiveMods="Alpha"\r\nActiveMods="Beta"\r\nActiveMods="Gamma"\r\nbShow=true\r\n',
  );
  const g = { id: "268500", name: "XCOM 2", dir, user };
  let s = await scan(g, db);
  let l = ml.list(g, data, s);
  assert.equal(l.writable, true);
  ml.apply(g, data, s, {
    ids: [by(s, "Gamma"), by(s, "Alpha")],
    base: l.sha,
  });
  assert.equal(
    fs.readFileSync(file, "utf8"),
    '[Engine.XComModOptions]\r\nActiveMods="Gamma"\r\nActiveMods="Alpha"\r\nbShow=true\r\n',
  );
  let b = ml.list(g, data, s).backups;
  assert.equal(b.length, 1);
  assert.equal(b[0].count, 3);
  ml.remove(g, data, b[0].id);
  assert.equal(ml.list(g, data, s).backups.length, 0);
});

test("XCOM 2: ActiveMods in other sections are left alone; stale temp files are swept", async () => {
  const root = tmp(),
    dir = j(root, "game"),
    user = j(root, "user"),
    data = tmp(),
    db = j(root, "index.db");
  for (let n of ["Alpha", "Beta"])
    put(j(dir, "XComGame/Mods", n, n + ".XComMod"), "[mod]\nTitle=" + n);
  const file = j(user, "XComGame/Config/XComModOptions.ini");
  put(
    file,
    "[Other.Section]\nActiveMods=Keep\n[Engine.XComModOptions]\nActiveMods=Alpha\nActiveMods=Beta\n",
  );
  put(file + ".modscope-a1b2c3", "left by a cancelled write");
  put(file + ".modscope-notours", "not ModScope's name");
  const g = { id: "268500", name: "XCOM 2", dir, user };
  let s = await scan(g, db);
  let l = ml.list(g, data, s);
  ml.apply(g, data, s, { ids: [by(s, "Beta")], base: l.sha });
  assert.equal(
    fs.readFileSync(file, "utf8"),
    "[Other.Section]\nActiveMods=Keep\n[Engine.XComModOptions]\nActiveMods=Beta\n",
  );
  assert.ok(!fs.existsSync(file + ".modscope-a1b2c3"));
  assert.ok(fs.existsSync(file + ".modscope-notours"));
});

test("Unsupported game: backups work, switching is refused", async () => {
  const root = tmp(),
    data = tmp(),
    file = j(root, "plugins.txt");
  put(file, "*A.esp\n");
  const g = { id: "489830", name: "Skyrim", dir: root, config: file };
  let l = ml.list(g, data, { mods: [] });
  assert.equal(l.writable, false);
  let b = ml.snapshot(g, data, { mods: [] }, "Mine");
  assert.equal(ml.list(g, data, { mods: [] }).backups[0].label, "Mine");
  assert.throws(() => ml.apply(g, data, { mods: [] }, { ids: [] }));
  fs.writeFileSync(file, "*B.esp\n");
  ml.restore(g, data, { mods: [] }, { id: b.id });
  assert.equal(fs.readFileSync(file, "utf8"), "*A.esp\n");
});

test("the pre-test backup survives 31 more applies and the returned hash matches disk", async () => {
  const f = fixture(),
    data = tmp(),
    file = j(f.user, "dlc_load.json");
  // A BOM must not break the returned hash.
  fs.writeFileSync(file, "\uFEFF" + fs.readFileSync(file, "utf8"));
  const original = fs.readFileSync(file);
  let s = await scan(f.g, f.db);
  const k1 = by(s, "Kingdom 1"),
    k2 = by(s, "Kingdom 2"),
    k3 = by(s, "Kingdom 3");
  let first = ml.apply(f.g, data, s, { ids: [k1, k3], test: true });
  assert.equal(
    first.sha,
    require("crypto")
      .createHash("sha256")
      .update(fs.readFileSync(file))
      .digest("hex"),
  );
  let base = first.sha;
  for (let n = 0; n < 31; n++) {
    let r = ml.apply(f.g, data, s, {
      ids: n % 2 ? [k1, k3] : [k2, k3],
      base,
    });
    base = r.sha;
  }
  let l = ml.list(f.g, data, s);
  assert.ok(l.backups.some((b) => b.id === first.backup && b.kind === "test"));
  assert.ok(l.backups.filter((b) => b.kind === "auto").length <= 30);
  ml.restore(f.g, data, s, { id: first.backup });
  assert.deepEqual(fs.readFileSync(file), original);
});

test("RimWorld: a list that drops Core is refused", async () => {
  const root = tmp(),
    dir = j(root, "game"),
    user = j(root, "user"),
    data = tmp(),
    db = j(root, "index.db");
  const about = (path, id, name) =>
    put(
      j(path, "About/About.xml"),
      `<ModMetaData><packageId>${id}</packageId><name>${name}</name></ModMetaData>`,
    );
  about(j(dir, "Data/Core"), "Ludeon.RimWorld", "Core");
  about(j(dir, "Mods/A"), "author.a", "Mod A");
  put(j(dir, "Version.txt"), "1.5.4104 rev435");
  const file = j(user, "Config/ModsConfig.xml");
  put(
    file,
    "<ModsConfigData><activeMods><li>ludeon.rimworld</li><li>author.a</li></activeMods></ModsConfigData>",
  );
  const before = fs.readFileSync(file);
  const g = { id: "294100", name: "RimWorld", dir, user };
  let s = await scan(g, db);
  assert.ok(s.mods[by(s, "Core")].builtin);
  assert.throws(
    () => ml.apply(g, data, s, { ids: [by(s, "Mod A")] }),
    /part of the game/,
  );
  assert.deepEqual(fs.readFileSync(file), before);
});
