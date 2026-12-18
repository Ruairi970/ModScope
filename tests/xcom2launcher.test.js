// XCOM 2 Launcher reader. Fixtures follow the launcher's source
// (X2CommunityCore/xcom2-launcher: Settings.cs, ModEntry.cs, XComEnvironment.cs) and
// have NOT been compared with a settings.json from a real machine.
const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("fs"),
  os = require("os"),
  { join: j } = require("path");
const aml = require("../core/managers/xcom2Launcher"),
  { detectAll } = require("../core/managers");

const dir = () => fs.mkdtempSync(j(os.tmpdir(), "ms-aml-"));
function put(f, t) {
  fs.mkdirSync(j(f, ".."), { recursive: true });
  fs.writeFileSync(f, t);
}
const mod = (ID, x = {}) => ({
  ID,
  Name: ID + " name",
  Path: "C:\\m\\" + ID,
  ...x,
});
const settings = (cats, extra = {}) =>
  JSON.stringify({
    Game: 268500,
    ModPaths: ["C:\\Steam\\steamapps\\workshop\\content\\268500\\"],
    Mods: { Entries: cats },
    ...extra,
  });

test("settings.json: list order by Index across categories, defaults for omitted fields", () => {
  let r = aml._internal.parseSettings(
    JSON.parse(
      settings({
        Weapons: {
          Index: 1,
          Entries: [
            mod("B", { Index: 2, isActive: true, WorkshopID: 222 }),
            mod("C", { Index: 1 }),
          ],
        },
        // Index 0 and isActive false are left out by the launcher when saving.
        Unsorted: { Entries: [mod("A", { isActive: true })] },
      }),
    ),
  );
  assert.deepEqual(
    r.mods.map((m) => [m.position, m.descriptor, m.enabled, m.steamId]),
    [
      [1, "A", true, null],
      [2, "C", false, null],
      [3, "B", true, "222"],
    ],
  );
  assert.equal(r.mods[0].source, "xcom2Launcher:Unsorted");
  assert.throws(
    () => aml._internal.parseSettings({ Game: 882100, Mods: { Entries: {} } }),
    /another game/,
  );
});

test("active list: settings.json with drift warning, ActiveMods fallback, nothing found", () => {
  let user = dir(),
    prog = dir();
  put(
    j(user, "XComGame/Config/XComModOptions.ini"),
    "[Engine.XComModOptions]\nActiveMods=A\nActiveMods=Z\n-ActiveMods=Z\nActiveMods=Old\n",
  );
  put(
    j(prog, "settings.json"),
    "\uFEFF" +
      settings({
        X: {
          Entries: [
            mod("A", { isActive: true }),
            mod("B", { Index: 1, isActive: true }),
          ],
        },
      }),
  );
  let r = aml.activePlayset({ userDir: user, amlPath: prog });
  assert.equal(r.ok, true);
  assert.equal(r.source, "xcom2Launcher");
  assert.deepEqual(
    r.playset.mods.map((m) => m.descriptor),
    ["A", "B"],
  );
  assert.match(
    r.warnings.join(),
    /1 enabled in the launcher only, 1 in the game file only/,
  );
  assert.deepEqual(aml.detect({ userDir: user, amlPath: prog }).present, true);
  let ls = aml.listPlaysets({
    userDir: user,
    amlPath: j(prog, "settings.json"),
  });
  assert.equal(ls.playsets[0].enabledCount, 2);

  r = aml.activePlayset({ userDir: user });
  assert.equal(r.fallback, true);
  assert.deepEqual(
    r.playset.mods.map((m) => m.descriptor),
    ["A", "Old"],
  );
  assert.equal(aml.detect({ userDir: user }).present, false);
  assert.equal(aml.activePlayset({ userDir: dir() }).ok, false);
  assert.equal(aml.exportFor().ok, false);
});

test("collection files: settings.json and an exported profile", () => {
  let d = dir();
  put(
    j(d, "settings.json"),
    settings({ X: { Entries: [mod("A", { isActive: true })] } }),
  );
  let r = aml.readCollectionFile(j(d, "settings.json"));
  assert.equal(r.format, "xcom2Launcher.settings");
  assert.equal(r.mods[0].descriptor, "A");
  put(
    j(d, "My profile.txt"),
    "Unsorted\n\tHero\tHero_WotC\t123\thttps://steamcommunity.com/sharedfiles/filedetails/?id=123\n",
  );
  r = aml.readCollectionFile(j(d, "My profile.txt"));
  assert.equal(r.format, "xcom2Launcher.profile");
  assert.equal(r.name, "My profile");
  assert.deepEqual(
    r.mods.map((m) => [m.descriptor, m.position]),
    [["Hero_WotC", null]],
  );
  put(j(d, "junk.txt"), "hello");
  assert.equal(aml.readCollectionFile(j(d, "junk.txt")).ok, false);
});

test("config order: ModRootDirs order, then folder name compared as text", () => {
  let user = dir(),
    game = j(dir(), "XCOM 2"),
    work = j(dir(), "workshop/content/268500"),
    local = j(game, "XCom2-WarOfTheChosen/XComGame/Mods");
  put(
    j(user, "XComGame/Config/XComEngine.ini"),
    "[Engine.DownloadableContentEnumerator]\nModRootDirs=" +
      work.replaceAll("/", "\\") +
      "\\\nModRootDirs=..\\..\\XComGame\\Mods\\\n",
  );
  let mods = [
    { id: "Zed", path: j(local, "Zed") },
    { id: "w20", path: j(work, "20") },
    { id: "w100", path: j(work, "100") },
    { id: "alpha", path: j(local, "alpha") },
    { id: "w101", path: j(work, "101") },
    { id: "lost", path: j(dir(), "lost") },
  ];
  let r = aml.configOrder({ userDir: user, gameDir: game, wotc: true }, mods);
  assert.equal(r.ok, true);
  assert.equal(r.basis, "XComEngine.ini ModRootDirs");
  assert.deepEqual(
    r.order.map((x) => x.id),
    ["w100", "w101", "w20", "alpha", "Zed"],
  );
  assert.deepEqual(r.unplaced, ["lost"]);
  // "ModScope..." sorts before "Zed" in the last root, so no root lets it load last.
  assert.deepEqual(r.lastRoots("ModScopeCompatibilityPatch"), []);
  assert.deepEqual(r.lastRoots("zzzPatch"), ["..\\..\\XComGame\\Mods\\"]);

  // Without the game folder, a relative root still matches on its tail.
  r = aml.configOrder({ userDir: user }, mods);
  assert.deepEqual(
    r.order.map((x) => x.id),
    ["w100", "w101", "w20", "alpha", "Zed"],
  );
  // Workshop mods only: a letter-named patch sorts after numeric folders.
  r = aml.configOrder({ userDir: user }, mods.slice(1, 3));
  assert.deepEqual(r.lastRoots("ModScopeCompatibilityPatch").length, 2);

  // No XComEngine.ini: fall back to the launcher's ModPaths, else say why.
  let prog = dir();
  put(j(prog, "settings.json"), settings({}));
  r = aml.configOrder({ userDir: dir(), amlPath: prog }, [
    { id: "w20", path: j(work, "20") },
  ]);
  assert.equal(r.basis, "XCOM 2 Launcher mod folders");
  assert.equal(aml.configOrder({ userDir: dir() }, mods).ok, false);
});

test("registry: the XCOM 2 Launcher applies to XCOM 2 only", async () => {
  let found = await detectAll({ gameId: "268500", userDir: dir() });
  assert.deepEqual(
    found.map((x) => x.id),
    ["xcom2Launcher"],
  );
  assert.equal(
    (await detectAll({ gameId: "1158310", userDir: dir() })).some(
      (x) => x.id === "xcom2Launcher",
    ),
    false,
  );
});
