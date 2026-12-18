// Verified by synthetic fixtures only. The launcher database layout and the Irony file
// formats are modelled on Irony Mod Manager's source and have NOT been compared with
// real files from a real machine. Use "Export environment report" to close that gap.
const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("fs"),
  os = require("os"),
  crypto = require("crypto"),
  { join: j } = require("path");
const { launcherDb, makeZip, put } = require("./launcher-fixture"),
  fixture = require("./fixture"),
  launcher = require("../core/managers/paradoxLauncher"),
  irony = require("../core/managers/irony"),
  { detectAll, byId } = require("../core/managers"),
  { build, redactor } = require("../core/envreport");

const dir = () => fs.mkdtempSync(j(os.tmpdir(), "ms-mgr-"));
const sha = (f) =>
  crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");
const leftovers = () =>
  fs.readdirSync(os.tmpdir()).filter((x) => x.startsWith("modscope-launcher-"));
function userWith(opts, dlc = ["mod/ugc_111.mod", "mod/local_one.mod"]) {
  let user = dir(),
    db = launcherDb(j(user, "launcher-v2.sqlite"), opts);
  db.close();
  if (dlc)
    put(
      j(user, "dlc_load.json"),
      JSON.stringify({ enabled_mods: dlc, disabled_dlcs: [] }),
    );
  return user;
}

// ------------------------------------------------------------ Paradox Launcher reader
for (let version of ["v2", "v5"])
  test(
    "launcher " +
      version +
      ": playsets, active flag, order, enabled flags, unresolved links",
    () => {
      let userDir = userWith({ version }),
        ctx = { gameId: "1158310", userDir },
        list = launcher.listPlaysets(ctx);
      assert.equal(list.ok, true);
      assert.equal(list.source, "launcher-v2.sqlite");
      // v5 hides the playset marked isRemoved
      assert.deepEqual(
        list.playsets.map((x) => x.name).sort(),
        version === "v5"
          ? ["Other", "Secret Playset Name"]
          : ["Other", "Secret Playset Name"],
      );
      let a = list.playsets.find((x) => x.name === "Secret Playset Name");
      assert.equal(a.active, true);
      assert.equal(a.modCount, 5);
      assert.equal(a.enabledCount, 4);
      assert.equal(list.playsets.find((x) => x.name === "Other").active, false);

      let r = launcher.activePlayset(ctx);
      assert.equal(r.ok, true);
      assert.equal(r.fallback, undefined);
      assert.equal(r.playset.name, "Secret Playset Name");
      // 2 sorts before 10 numerically, and fixed-width hex text sorts the same way
      assert.deepEqual(
        r.playset.mods.map((m) => m.name),
        ["Super Secret Mod", "Second", "Paradox One", "Local One", null],
      );
      assert.deepEqual(
        r.playset.mods.map((m) => m.position),
        [1, 2, 3, 4, 5],
      );
      assert.deepEqual(
        r.playset.mods.map((m) => m.enabled),
        [true, true, false, true, true],
      );
      assert.equal(r.playset.mods[0].steamId, "111");
      assert.equal(r.playset.mods[0].descriptor, "mod/ugc_111.mod");
      assert.equal(r.playset.mods[2].pdxId, "333");
      assert.equal(r.playset.mods[4].unresolved, true);
      assert.match(list.schema.guess, version === "v5" ? /newer/ : /older/);
      assert.deepEqual(leftovers(), []);
    },
  );

test("launcher: reads data that only exists in the WAL file, and never touches the original", () => {
  let user = dir(),
    live = launcherDb(j(user, "launcher-v2.sqlite"), { wal: true });
  try {
    // The launcher is "running": rows live in the -wal, not yet in the main file.
    assert.ok(fs.existsSync(j(user, "launcher-v2.sqlite-wal")), "WAL present");
    let files = fs.readdirSync(user).sort(),
      before = Object.fromEntries(
        files
          .filter((f) => f.includes("sqlite"))
          .map((f) => [f, sha(j(user, f))]),
      );
    let r = launcher.activePlayset({ gameId: "1158310", userDir: user });
    assert.equal(r.playset.name, "Secret Playset Name");
    assert.equal(r.playset.mods.length, 5);
    assert.deepEqual(
      fs.readdirSync(user).sort(),
      files,
      "no files created next to the original",
    );
    for (let f of Object.keys(before))
      assert.equal(sha(j(user, f)), before[f], f + " unchanged");
    assert.deepEqual(leftovers(), []);
  } finally {
    live.close();
  }
});

test("launcher: missing database falls back to dlc_load.json with a reason", () => {
  let userDir = userWith({}, ["mod/ugc_111.mod", "mod/local_one.mod"]);
  fs.rmSync(j(userDir, "launcher-v2.sqlite"));
  let ctx = { gameId: "1158310", userDir };
  let list = launcher.listPlaysets(ctx);
  assert.equal(list.ok, false);
  assert.match(list.reason, /No launcher database/);
  let r = launcher.activePlayset(ctx);
  assert.equal(r.ok, true);
  assert.equal(r.fallback, true);
  assert.equal(r.source, "dlc_load.json");
  assert.match(r.reason, /No launcher database/);
  assert.deepEqual(
    r.playset.mods.map((m) => m.descriptor),
    ["mod/ugc_111.mod", "mod/local_one.mod"],
  );
  assert.deepEqual(
    r.playset.mods.map((m) => m.position),
    [1, 2],
  );
});

test("launcher: corrupt or locked-looking database never throws and falls back", () => {
  let userDir = userWith({});
  fs.writeFileSync(j(userDir, "launcher-v2.sqlite"), crypto.randomBytes(4096));
  let r = launcher.activePlayset({ gameId: "1158310", userDir });
  assert.equal(r.fallback, true);
  assert.ok(r.reason.length > 5);
  assert.equal(r.playset.mods.length, 2);
  assert.deepEqual(leftovers(), []);
});

test("launcher: schema drift is named precisely and falls back; extra tables and columns are tolerated", () => {
  let a = userWith({ drift: "noPosition" }),
    ra = launcher.activePlayset({ gameId: "1158310", userDir: a });
  assert.equal(ra.fallback, true);
  assert.match(ra.reason, /Columns not found in playsets_mods: position/);
  let b = userWith({ drift: "noModsTable" }),
    rb = launcher.listPlaysets({ gameId: "1158310", userDir: b });
  assert.equal(rb.ok, false);
  assert.match(rb.reason, /Table not found: mods/);
  // unrelated_future_table and descriptionPdx exist in the v5 fixture and must not matter
  assert.equal(
    launcher.listPlaysets({ gameId: "1158310", userDir: userWith({}) }).ok,
    true,
  );
});

test("launcher: no active playset, and nothing readable at all", () => {
  let user = userWith({});
  let db = new (require("node:sqlite").DatabaseSync)(
    j(user, "launcher-v2.sqlite"),
  );
  db.exec("UPDATE playsets SET isActive = 0");
  db.close();
  let r = launcher.activePlayset({ gameId: "1158310", userDir: user });
  assert.equal(r.fallback, true);
  assert.match(r.reason, /no active playset/);
  fs.rmSync(j(user, "dlc_load.json"));
  r = launcher.activePlayset({ gameId: "1158310", userDir: user });
  assert.equal(r.ok, false);
  assert.match(r.reason, /no active playset.*dlc_load\.json/);
});

// ------------------------------------------------------------ Irony collection files
const launcherJsonV2 = {
  game: "ck3",
  name: "My Playset",
  mods: [
    {
      displayName: "Third",
      enabled: true,
      steamId: "3",
      position: "0000001003",
    },
    { displayName: "First", enabled: true, pdxId: "1", position: "0000001001" },
    {
      displayName: "Off",
      enabled: false,
      steamId: "9",
      position: "0000001002",
    },
  ],
};
test("irony: launcher-style JSON, hex and numeric positions, BOM, disabled kept and flagged", async () => {
  let d = dir(),
    f = j(d, "c.json");
  fs.writeFileSync(f, "\uFEFF" + JSON.stringify(launcherJsonV2));
  let r = await irony.readCollectionFile(f);
  assert.equal(r.ok, true);
  assert.equal(r.format, "paradox-launcher-json-v2");
  assert.equal(r.name, "My Playset");
  assert.deepEqual(
    r.mods.map((m) => m.name),
    ["First", "Off", "Third"],
  );
  assert.deepEqual(
    r.mods.map((m) => m.enabled),
    [true, false, true],
  );
  assert.equal(r.mods[0].pdxId, "1");
  assert.equal(r.mods[2].steamId, "3");
  fs.writeFileSync(
    f,
    JSON.stringify({
      ...launcherJsonV2,
      mods: launcherJsonV2.mods.map((m, i) => ({
        ...m,
        position: [3, 1, 2][i],
      })),
    }),
  );
  r = await irony.readCollectionFile(f);
  assert.equal(r.format, "paradox-launcher-json-v3");
  assert.deepEqual(
    r.mods.map((m) => m.name),
    ["First", "Off", "Third"],
  );
});

const collection = {
  Game: "ck3",
  Name: "Irony Set",
  PatchModEnabled: true,
  Mods: ["mod/ugc_111.mod", "mod/local_one.mod"],
  ModNames: ["Super Secret Mod", "Local One"],
  ModPaths: ["C:/ws/111", "D:/dev/local_one"],
  ModIds: [{ SteamId: 111 }, {}],
};
test("irony: native ZIP export reads only exported.json, counts bundled files, pairs parallel lists", async () => {
  let d = dir(),
    f = j(d, "export.zip");
  fs.writeFileSync(
    f,
    makeZip({
      "exported.json": JSON.stringify(collection),
      "irony_exported_mods/abc/descriptor.mod": "x".repeat(50),
      "irony_exported_mods/abc/common/a.txt": "y",
    }),
  );
  let r = await irony.readCollectionFile(f);
  assert.equal(r.ok, true);
  assert.equal(r.format, "irony-collection");
  assert.equal(r.name, "Irony Set");
  assert.equal(r.bundledFiles, 2);
  assert.deepEqual(r.warnings, []);
  assert.deepEqual(
    r.mods.map((m) => [m.descriptor, m.name, m.path, m.steamId]),
    [
      ["mod/ugc_111.mod", "Super Secret Mod", "C:/ws/111", "111"],
      ["mod/local_one.mod", "Local One", "D:/dev/local_one", null],
    ],
  );
});

test("irony: mismatched list lengths use the primary list and warn", async () => {
  let d = dir(),
    f = j(d, "c.json");
  fs.writeFileSync(
    f,
    JSON.stringify({
      ...collection,
      ModNames: ["Only one"],
      ModIds: [{ SteamId: 1 }, {}, {}],
    }),
  );
  let r = await irony.readCollectionFile(f);
  assert.equal(r.ok, true);
  assert.equal(r.mods.length, 2);
  assert.ok(r.warnings.some((w) => /differ in length/.test(w)));
  assert.ok(r.warnings.some((w) => /ModIds differ/.test(w)));
  assert.deepEqual(
    r.mods.map((m) => m.name),
    [null, null],
    "names from the untrusted list are not applied",
  );
});

test("irony: bad inputs return a reason, never throw", async () => {
  let d = dir(),
    check = async (name, content, re) => {
      let f = j(d, name);
      fs.writeFileSync(f, content);
      let r = await irony.readCollectionFile(f);
      assert.equal(r.ok, false, name);
      assert.match(r.reason, re, name);
    };
  await check("garbage.json", "not json {", /Not valid JSON/);
  await check("other.json", JSON.stringify({ hello: 1 }), /Not a recognised/);
  await check("array.json", "[1,2]", /Not a recognised/);
  await check(
    "noexport.zip",
    makeZip({ "other.txt": "x" }),
    /No exported\.json/,
  );
  await check(
    "badcrc.zip",
    makeZip({ "exported.json": JSON.stringify(collection) }, { badCrc: true }),
    /checksum/,
  );
  assert.equal(
    (await irony.readCollectionFile(j(d, "missing.json"))).ok,
    false,
  );
});

test("irony: detects its own patch mods by the IronyModManager_ prefix", () => {
  let user = dir();
  put(
    j(user, "mod/IronyModManager_My Set.mod"),
    'name="IronyModManager_My Set"',
  );
  put(j(user, "mod/ordinary.mod"), 'name="x"');
  let d = irony.detect({ userDir: user });
  assert.equal(d.present, true);
  assert.deepEqual(d.evidence, ["Irony patch mod: IronyModManager_My Set.mod"]);
  assert.equal(irony.isPatchName("IronyModManager_X"), true);
  assert.equal(irony.isPatchName("ironymodmanager_x"), false);
  assert.equal(irony.detect({ userDir: dir() }).present, false);
});

test("registry: both managers apply to CK3 only; unsupported actions say why", async () => {
  let user = userWith({});
  let found = await detectAll({ gameId: "1158310", userDir: user });
  assert.deepEqual(
    found.map((x) => x.id),
    ["paradoxLauncher", "irony"],
  );
  assert.equal(found[0].present, true);
  assert.deepEqual(await detectAll({ gameId: "294100", userDir: user }), []);
  for (let m of [launcher, irony])
    assert.equal((await m.exportFor({}, [])).ok, false);
  assert.equal(byId("irony"), irony);
});

// ------------------------------------------------------------ Environment report
test("environment report: structure only, redacted, read-only", async () => {
  let f = fixture(),
    db = launcherDb(j(f.user, "launcher-v2.sqlite")),
    home = dir();
  db.close();
  put(
    j(f.user, "mods_registry.json"),
    JSON.stringify({
      "guid-1": {
        id: "guid-1",
        status: "ready_to_play",
        displayName: "Super Secret Mod",
      },
      "guid-2": { id: "guid-2", status: "failed" },
    }),
  );
  put(
    j(f.user, "game_data.json"),
    JSON.stringify({ modsOrder: ["guid-1"], gameVersion: "1.2" }),
  );
  put(
    j(f.user, "dlc_load.json"),
    JSON.stringify({
      enabled_mods: ["mod/ugc_111.mod", "mod/local_one.mod", "weird"],
      disabled_dlcs: [],
    }),
  );
  let before = fs.readdirSync(f.user).sort(),
    r = await build(
      { ...f.g, user: f.user },
      { home, documents: j(home, "Documents") },
    );
  assert.deepEqual(
    fs.readdirSync(f.user).sort(),
    before,
    "nothing written to the data folder",
  );
  assert.deepEqual(leftovers(), []);

  let names = Object.fromEntries(r.files.map((x) => [x.name, x]));
  assert.equal(names["dlc_load.json"].exists, true);
  assert.ok(names["launcher-v2.sqlite"].bytes > 0);
  assert.ok(names["launcher-v2.sqlite"].modified);
  assert.equal(names["playsets.json"].exists, false);

  assert.equal(r.launcher.readable, true);
  assert.deepEqual(
    r.launcher.tables.playsets_mods.columns.map((c) => c.toLowerCase()),
    ["playsetid text", "modid text", "enabled boolean", "position integer"],
  );
  assert.equal(r.launcher.tables.mods.rows, 4);
  assert.match(r.launcher.schemaGuess, /newer/);
  assert.deepEqual(r.launcher.positionStorage, [{ t: "integer", n: 6 }]);
  assert.deepEqual(r.launcher.positionSamples, [1, 1, 2]);
  assert.deepEqual(r.launcher.mods.sourceCounts, {
    local: 1,
    pdx: 1,
    steam: 2,
  });
  assert.deepEqual(r.launcher.mods.dirPathCounts, {
    steamWorkshop: 2,
    elsewhere: 2,
  });
  assert.deepEqual(r.launcher.mods.gameRegistryIdShapes, {
    workshopStyle: 3,
    localStyle: 1,
    none: 0,
    other: 0,
  });
  assert.deepEqual(r.json["dlc_load.json"].enabledModShapes, {
    workshopStyle: 1,
    localStyle: 1,
    other: 1,
  });
  assert.deepEqual(r.json["mods_registry.json"].statusCounts, {
    ready_to_play: 1,
    failed: 1,
  });
  assert.ok(r.json["mods_registry.json"].entryKeys.includes("displayName"));
  assert.deepEqual(r.json["game_data.json"].keys, ["modsOrder", "gameVersion"]);
  assert.deepEqual(
    r.managers.map((m) => m.id),
    ["paradoxLauncher", "irony"],
  );
  assert.deepEqual(r.irony, { configured: false, exists: false });

  // No personal content and no raw paths anywhere in the serialized report.
  let text = JSON.stringify(r);
  for (let secret of [
    "Secret Playset Name",
    "Super Secret Mod",
    "Local One",
    "Paradox One",
    "Deleted",
  ])
    assert.ok(!text.includes(secret), "leaked: " + secret);
  assert.ok(!text.includes(f.user), "raw data-folder path leaked");
  assert.ok(!text.includes(home), "home path leaked");
  assert.equal(r.dataFolder.path, "<paradox-data>");
});

test("environment report: missing data folder and unreadable database are reported, not thrown", async () => {
  let f = fixture(),
    r = await build({ ...f.g, user: j(f.root, "nope") });
  assert.equal(r.dataFolder.found, false);
  assert.ok(r.notes.some((n) => /not found/.test(n)));
  fs.writeFileSync(j(f.user, "launcher-v2.sqlite"), crypto.randomBytes(2048));
  r = await build({ ...f.g, user: f.user });
  assert.equal(r.launcher.readable, false);
  assert.ok(r.launcher.error);
});

test("redactor replaces known folders longest-first and any Users or home name", () => {
  let r = redactor([
    [
      "C:\\Users\\sam\\Documents\\Paradox Interactive\\Crusader Kings III",
      "<paradox-data>",
    ],
    ["C:\\Users\\sam", "<home>"],
  ]);
  assert.deepEqual(
    r({
      a: "C:\\Users\\sam\\Documents\\Paradox Interactive\\Crusader Kings III\\mod",
      b: ["C:/Users/sam/x", "D:\\Users\\other\\y", "/home/zed/z"],
      n: 3,
    }),
    {
      a: "<paradox-data>\\mod",
      b: ["<home>/x", "D:\\Users\\<user>\\y", "/home/<user>/z"],
      n: 3,
    },
  );
});
