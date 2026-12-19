// Fixtures are synthetic unless explicitly marked. No runtime game code runs here.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const { join } = require("path"),
  fs = require("fs"),
  { createHash } = require("crypto");
const {
  definitions,
  dependencies,
  analyze,
  metadata,
  parseAML,
} = require("../core/xcom");
const fixture = require("./fixture");

function scenario(spec, options = {}) {
  const defs = new Map(),
    errors = [],
    findings = [],
    mods = [];
  for (const [
    i,
    {
      id = "mod" + i,
      enabled = true,
      ini = "",
      file = "config/xcomgame.ini",
      ...props
    },
  ] of spec.entries()) {
    mods.push({
      id,
      descriptor: id + ".XComMod",
      requires: [],
      incompatible: [],
      enabled,
      ...props,
    });
    for (const item of definitions(file, ini)) {
      const group = defs.get(item.key) || [];
      group.push({ ...item, i, file });
      defs.set(item.key, group);
    }
  }
  dependencies({ mods, defs, errors });
  analyze({
    mods,
    defs,
    g: { wotc: true, ...options },
    issue: (category, severity, title, ids, action, file, strength, details) =>
      findings.push({
        category,
        severity,
        title,
        ids,
        action,
        file,
        strength,
        details,
      }),
  });
  return { defs, errors, findings, mods };
}
const section = (source, file = "config/xcomgame.ini") => ({
  file,
  ini: "[Weapons]\n" + source,
});
const override = (base, to, op = "+") =>
  op +
  'ModClassOverrides=(BaseGameClass="' +
  base +
  '", ModClass="' +
  to +
  '")';
const engine = (...statements) => ({
  file: "config/xcomengine.ini",
  ini: "[Engine.Engine]\n" + statements.join("\n"),
});

test("Reconstructed AML grouped export takes DLCNames, not names, tags or workshop IDs", () => {
  const text =
    "Class mods (2):\n\tScout Class  \tScout_WotC  \t123456\trole;class\n\tMy hero  \tHero\tUnknown\nUI (1):\n  Map   \tMapOverlay\t https://steamcommunity.com/sharedfiles/filedetails/?id=987";
  assert.deepEqual(parseAML(text), ["Scout_WotC", "Hero", "MapOverlay"]);
  assert.equal(parseAML("[Engine]\nActiveMods=NoTabs"), null);
});
test("AML disabled descriptor preserves upstream identity without implying Workshop installation", () => {
  const f = fixture(),
    m = { path: f.dir };
  f.put(
    join(f.dir, "Scout.XComMod-disabled"),
    "[mod]\nTitle=Scout class\nPublishedFileID=123456\nRequiresXPACK=true\nRequiredDLC=Alien Hunters",
  );
  metadata({}, m);
  assert.equal(m.id, "Scout");
  assert.equal(m.amlDisabled, true);
  assert.equal(m.workshop, undefined);
  assert.equal(m.publishedId, "123456");
  assert.equal(m.requiresXPack, true);
  assert.deepEqual(m.declaredDLC, ["Alien Hunters"]);
  assert.deepEqual(m.requires, []);
});
test("Multiple XComMod descriptors are ambiguous", () => {
  const f = fixture();
  for (const k of ["Scout", "Scout2"])
    f.put(join(f.dir, k + ".XComMod"), "[mod]\nTitle=Scout");
  assert.throws(() => metadata({}, { path: f.dir }), /Multiple/);
});
test("WOTC flag mismatch is directional and follows edition, not installation ownership", () => {
  assert.deepEqual(scenario([{ requiresXPack: false }]).findings, []);
  const r = scenario(
    [{ requiresXPack: true }, { requiresXPack: true, enabled: false }],
    { wotc: false },
  );
  assert.equal(r.findings.length, 1);
  assert.deepEqual(r.findings[0].ids, [0]);
});
test("Cooperative additions to class and faction arrays and listeners differ from removals", () => {
  const a = section(
    "+Classes=Medic\n+Factions=Frost\n+Listeners=Library.Shared\n+Tiers=Laser",
  );
  const b = section(
    ".Classes=Scout\n+Factions=Bio\n+Listeners=Library.Shared\n+Tiers=Coil",
  );
  assert.deepEqual(scenario([a, b]).findings, []);
});
test("Reconstructed documented XCOM textual equality compares struct formatting and leading zeroes", () => {
  const a = section("+SArray=(i=5)\n+SArray=(i=6)\n+IArray=01");
  const b = section("-SArray=(i = 6)\n-IArray=1");
  assert.deepEqual(scenario([a, b]).findings, []);
  const r = scenario([a, b, section("-SArray=(i=5)")]);
  assert.equal(r.findings.length, 1);
  assert.deepEqual(r.findings[0].ids.sort(), [0, 2]);
});
test("Loot table clear can discard another provider but does not have guaranteed precedence", () => {
  const { findings } = scenario([
    section("+Loot=Reward"),
    section("!Loot=()\n+Loot=Basic"),
  ]);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].strength, "Moderate");
});
test("Cooperative static indices and private config files do not share scalar slots", () => {
  const a = section("Tier[0]=Laser\nDamage=10");
  assert.deepEqual(
    scenario([
      a,
      section("Tier[1]=Coil"),
      section("Damage=11", "config/other.ini"),
    ]).findings,
    [],
  );
  const r = scenario([a, section("Damage=7\nDamage=10"), section("Damage=12")]);
  assert.equal(r.findings.length, 1);
  assert.ok(r.findings[0].title.includes("damage"));
});
test("Active class override competition ignores case and inactive, unrelated providers", () => {
  const a = engine(override("XComHUD", "A.HUD"));
  const b = engine(override("XCOMHUD", "B.HUD"));
  const c = engine(override("Strategy", "C.Layer"));
  assert.deepEqual(scenario([a, c, { ...b, enabled: false }]).findings, []);
  assert.deepEqual(
    scenario([a, engine(override("xcomhud", "a.hud"))]).findings,
    [],
  );
  const report = scenario([a, b, c]).findings[0];
  assert.equal(report.severity, "High");
  assert.deepEqual(report.ids, [0, 1]);
  assert.equal(report.details[0].line, 2);
});
test("A mod withdrawing its own override cancels its claim", () => {
  const a = engine(
    override("Ability", "A.Fire"),
    override("Ability", "A.Fire", "-"),
  );
  assert.deepEqual(
    scenario([a, engine(override("Ability", "B.Fire"))]).findings,
    [],
  );
});
test("Reconstructed Highlander integration can supply a requirement and suppress an incompatibility", () => {
  const a = {
    id: "SoldierMod",
    ini: '[SoldierMod CHModDependency]\n+RequiredMods="LegacyPromotion"\n+IncompatibleMods="LegacyRanks"',
  };
  const b = {
    id: "Integration",
    ini: '[Integration CHModDependency]\n+IgnoreRequiredMods="LegacyPromotion"\n+IgnoreIncompatibleMods="LegacyRanks"',
  };
  assert.deepEqual(scenario([a, b]).mods[0].requires, []);
  assert.deepEqual(scenario([a, b]).mods[0].incompatible, []);
  assert.deepEqual(scenario([a, { ...b, enabled: false }]).mods[0].requires, [
    "LegacyPromotion",
  ]);
});
test("Highlander cross-mod metadata names a target, absent sections do not infect the declarer", () => {
  const r = scenario([
    { id: "Main" },
    {
      id: "DataPack",
      ini: '[Main CHModDependency]\n+RequiredMods="Helper"\n[Missing CHModDependency]\n+RequiredMods="Other"',
    },
  ]);
  assert.deepEqual(
    r.mods.map((m) => m.requires),
    [["Helper"], []],
  );
  assert.equal(r.mods[0].chDeclarations[0].provider, "DataPack");
});
test("Minimum versions are checked only against actual available version fields", () => {
  const a = {
    id: "Main",
    ini: "[Main CHModDependency]\nRequiredHighlanderVersion=(MajorVersion=1,MinorVersion=32,PatchVersion=0)",
  };
  const b = { id: "X2WOTCCommunityHighlander", version: "1.31.9" };
  assert.equal(scenario([a, b]).findings[0].severity, "Moderate");
  assert.equal(scenario([a]).findings[0].strength, "Unknown");
  assert.deepEqual(scenario([a, { ...b, version: "1.32.0" }]).findings, []);
});
test("Non-config examples and disabled class providers cannot trigger a live mismatch", () => {
  const a = engine(override("Ability", "A.Fire"));
  const b = engine(override("Ability", "B.Fire"));
  assert.deepEqual(
    scenario([a, { ...b, file: "examples/config/xcomengine.ini" }]).findings,
    [],
  );
  assert.equal(
    scenario([a, { ...b, enabled: null }]).findings[0].severity,
    "Informational",
  );
});
test("Integrated scan resolves Highlander declarations and checks disabled dependencies", async () => {
  const f = fixture(),
    dir = join(f.dir, "XCom2-WarOfTheChosen/XComGame/Mods");
  for (const id of ["Agent", "Library"])
    f.put(join(dir, id, id + ".XComMod"), "[mod]\nTitle=" + id);
  f.put(
    join(dir, "Agent/Config/XComGame.ini"),
    '[Agent CHModDependency]\n+RequiredMods="Library"',
  );
  const s = await require("../core/scan").scan(
    { dir: f.dir, id: "268500", wotc: true, order: [join(dir, "Agent")] },
    f.db,
  );
  assert.deepEqual(s.mods.find((m) => m.id === "Agent").requires, ["Library"]);
  assert.ok(
    s.findings.some(
      (x) =>
        x.category === "Dependency" &&
        x.title.toLowerCase().includes("disabled"),
    ),
  );
});
// Opt-in offline replay of third-party data. See docs/XCOM.md for retrieval.
if (process.env.XCOM_PUBLIC_DIR) {
  const raw = (f) =>
    fs.readFileSync(join(process.env.XCOM_PUBLIC_DIR, f), "utf8");
  const hash = (t) => createHash("sha256").update(t).digest("hex");
  test("Public source: LWOTC declarations and XCOM engine overrides at pinned revision", () => {
    const game = raw("lwXComGame.ini"),
      engine = raw("lwXComEngine.ini");
    assert.equal(
      hash(game),
      "986161f6d96e33d3520829a133400f50c4a4e981fcfe2e90a779b8db5404b25e",
    );
    assert.equal(
      hash(engine),
      "14c6078d936bb14585ac85bfba640639453827264039a0c690b2903185d7a89a",
    );
    const {
      mods: [lw],
    } = scenario([{ id: "LongWarOfTheChosen", ini: game }]);
    assert.equal(lw.highlanderMin, "1.32.0");
    assert.equal(lw.incompatible.length, 19);
    assert.deepEqual(lw.requires, [
      "X2WOTCCommunityHighlander",
      "robojumperSquadSelect_WotC",
      "BetterSecondWaveSupport",
      "WOTCRevertOverwatchRules",
      "X2WOTCCommunityPromotionScreen",
    ]);
    assert.equal(
      definitions("config/xcomengine.ini", engine).filter((x) => x.base).length,
      15,
    );
  });
  test("Public metadata replay: Marbozir collection IDs with synthetic inventory roots and unknown activation", async () => {
    const ids = [
      ...raw("marcollection").matchAll(
        /id="sharedfile_(\d+)" class="collectionItem"/g,
      ),
    ].map((m) => m[1]);
    assert.equal(
      hash(ids.join("\n")),
      "0d3a0ecc50298e7af949ac46bfac80fc38dfec2ab2eb13c7b94f5c0a7c2c1343",
      "Steam collection snapshot changed, revalidate labels before comparing.",
    );
    const f = fixture();
    for (const id of ids)
      f.put(
        join(f.lib, "workshop/content/268500", id, "readme.txt"),
        "synthetic inventory marker",
      );
    const s = await require("../core/scan").scan(
      { id: "268500", dir: f.dir, lib: f.lib, user: f.user, wotc: true },
      f.db,
    );
    assert.equal(s.mods.length, 481);
    assert.ok(s.mods.every((m) => m.enabled == null));
    assert.equal(s.mods.filter((m) => m.workshop === "1134256495").length, 1);
  });
}

test("War of the Chosen is detected from the game folder; Settings can override", async () => {
  const os = require("os"),
    root = fs.mkdtempSync(join(os.tmpdir(), "ms-wotc-")),
    dir = join(root, "XCOM 2"),
    docs = join(root, "Documents"),
    put = (f, t) => {
      fs.mkdirSync(require("path").dirname(f), { recursive: true });
      fs.writeFileSync(f, t);
    };
  for (const id of ["ClassA", "ClassB"])
    put(
      join(dir, "XCom2-WarOfTheChosen/XComGame/Mods", id, id + ".XComMod"),
      "[mod]\nTitle=" + id + "\nRequiresXPack=true",
    );
  put(
    join(
      docs,
      "My Games/XCOM2 War of the Chosen/XComGame/Config/XComModOptions.ini",
    ),
    "[Engine.XComModOptions]\nActiveMods=ClassA\nActiveMods=ClassB\n",
  );
  const { scan } = require("../core/scan"),
    db = join(root, "index.db");
  let s = await scan({ id: "268500", dir, docs }, db);
  assert.equal(s.wotc, true);
  assert.deepEqual(
    s.mods.map((m) => m.enabled),
    [true, true],
  );
  assert.ok(
    !s.findings.some((f) => /Requires War of the Chosen/.test(f.title)),
  );
  // A user who chose plain XCOM 2 in Settings keeps that choice.
  let plain = await scan(
    { id: "268500", dir, docs, wotc: false, wotcManual: true },
    db,
  );
  assert.equal(plain.wotc, false);
  // Only the WOTC user folder exists: WOTC is assumed too.
  fs.rmSync(join(dir, "XCom2-WarOfTheChosen/XComGame"), { recursive: true });
  const { wotcOf } = require("../core/adapters");
  assert.equal(wotcOf({ id: "268500", dir, docs }), true);
  fs.mkdirSync(join(docs, "My Games/XCOM2"), { recursive: true });
  assert.equal(wotcOf({ id: "268500", dir, docs }), false);
  fs.rmSync(root, { recursive: true });
});
