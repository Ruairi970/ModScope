// Game definitions as data (core/games/*.json) and the Paradox games that use
// the shared launcher formats.
const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  p = require("node:path"),
  { join: j } = p;
const G = require("../core/games"),
  { adapter, specs } = require("../core/adapters"),
  { scan } = require("../core/scan");

function put(f, t) {
  fs.mkdirSync(p.dirname(f), { recursive: true });
  fs.writeFileSync(f, t);
}

test("every game file is valid and the registry keeps the original games", () => {
  for (const id of [
    "1158310",
    "268500",
    "400750",
    "294100",
    "489830",
    "377160",
    "108600",
    "261550",
  ])
    assert.ok(specs[id], id);
  for (const id of [
    "281990",
    "394360",
    "236850",
    "859580",
    "529340",
    "3450310",
  ])
    assert.equal(G.get(id).family, "paradox", id);
  for (const g of Object.values(G.games)) assert.equal(G.check(g), g);
  assert.throws(
    () =>
      G.check({
        id: "1",
        title: "X",
        mods: ["{game}"],
        coverage: "c",
        metadata: "nope",
      }),
    /unknown metadata format/,
  );
  assert.throws(() => G.check({ id: "x" }), /Steam app ID/);
  assert.equal(G.expand("{user}/mod", { user: "" }), "");
  assert.equal(G.expand("{game}/game", { game: "/g" }), p.normalize("/g/game"));
  assert.ok(
    require("../core/managers/paradoxLauncher").games.includes("281990"),
  );
  assert.ok(
    !require("../core/managers/paradoxLauncher").games.includes("529340"),
  );
});

test("a new game file needs no code", (ctx) => {
  const dir = fs.mkdtempSync(j(os.tmpdir(), "ms-games-"));
  ctx.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(
    j(dir, "new.json"),
    JSON.stringify({
      id: "999999",
      title: "New Game",
      family: "paradox",
      userDir: "Paradox Interactive/New Game",
      mods: ["{user}/mod"],
      activation: { file: "{user}/dlc_load.json", format: "paradox-dlc-load" },
      metadata: "paradox-descriptor",
      coverage: "Descriptor and dlc_load.json",
    }),
  );
  const loaded = G.load(dir);
  assert.equal(loaded["999999"].title, "New Game");
  fs.writeFileSync(j(dir, "copy.json"), fs.readFileSync(j(dir, "new.json")));
  assert.throws(() => G.load(dir), /duplicate id/);
});

function steam(root, id, name) {
  const lib = j(root, "steamapps"),
    dir = j(lib, "common", name),
    user = j(root, "user"),
    content = j(lib, "workshop/content", id);
  put(
    j(lib, "appmanifest_" + id + ".acf"),
    `"AppState" { "appid" "${id}" "name" "${name}" "installdir" "${name}" "buildid" "7" }`,
  );
  return { lib, dir, user, content, db: j(root, "index.db") };
}

test("Stellaris uses the Paradox launcher formats and compares script objects", async (ctx) => {
  const root = fs.mkdtempSync(j(os.tmpdir(), "ms-stellaris-"));
  ctx.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const f = steam(root, "281990", "Stellaris");
  put(
    j(f.dir, "launcher-settings.json"),
    JSON.stringify({ rawVersion: "4.0.22" }),
  );
  put(j(f.dir, "common/buildings/00_buildings.txt"), "b_one = { cost = 1 }");
  for (const [id, body, extra] of [
    ["11", "b_one = { cost = 5 }", 'supported_version="v4.0.*"'],
    [
      "12",
      "b_one = { cost = 9 }\nb_two = { cost = 1 }",
      'supported_version="v3.*"\ndependencies={ "Mod 11" }',
    ],
  ]) {
    put(
      j(f.content, id, "descriptor.mod"),
      `name="Mod ${id}"\nremote_file_id="${id}"\n${extra}`,
    );
    put(j(f.content, id, "common/buildings/" + id + ".txt"), body);
    put(
      j(f.content, id, "events/" + id + ".txt"),
      "namespace = x\ncountry_event = { id = x." +
        id +
        " }\ncountry_event = { id = x.1 is_triggered_only = yes }",
    );
    put(
      j(f.user, "mod", "ugc_" + id + ".mod"),
      `name="Mod ${id}"\nremote_file_id="${id}"\npath="${j(f.content, id).replace(/\\/g, "/")}"`,
    );
  }
  put(
    j(f.user, "dlc_load.json"),
    JSON.stringify({ enabled_mods: ["mod/ugc_11.mod", "mod/ugc_12.mod"] }),
  );
  const g = {
    id: "281990",
    name: "Stellaris",
    lib: f.lib,
    dir: f.dir,
    user: f.user,
  };
  const a = adapter(g);
  assert.equal(a.title, "Stellaris");
  assert.equal(a.version, "4.0.22");
  assert.equal(a.vanilla, f.dir);
  const s = await scan(g, f.db);
  const by = Object.fromEntries(s.mods.map((m) => [m.name, m]));
  assert.equal(by["Mod 11"].pos, 1);
  assert.equal(by["Mod 12"].pos, 2);
  assert.equal(by["Mod 12"].enabled, true);
  assert.deepEqual(by["Mod 12"].requires, ["Mod 11"]);
  const titles = s.findings.map((x) => x.title);
  assert.ok(
    titles.some((t) => /Shared record • common\/buildings\/b_one/.test(t)),
    titles.join("\n"),
  );
  assert.ok(
    titles.some((t) => /(Matching|Shared) record • events\/x\.1$/.test(t)),
    titles.join("\n"),
  );
  assert.ok(!titles.some((t) => /country_event/.test(t)));
  assert.ok(
    titles.some((t) => /Declared support v3\.\* differs from 4\.0\.22/.test(t)),
  );
  assert.ok(!titles.some((t) => /Declared support v4\.0\.\*/.test(t)));
});

test("Victoria 3 reads .metadata/metadata.json and content_load.json", async (ctx) => {
  const root = fs.mkdtempSync(j(os.tmpdir(), "ms-vic3-"));
  ctx.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const f = steam(root, "529340", "Victoria 3");
  put(
    j(f.dir, "launcher/launcher-settings.json"),
    JSON.stringify({ rawVersion: "1.9.4" }),
  );
  put(j(f.dir, "game/common/laws/00.txt"), "law_x = { }");
  for (const id of ["21", "22", "23"])
    put(
      j(f.content, id, ".metadata/metadata.json"),
      JSON.stringify({
        name: "Vic " + id,
        id: "vic.mod." + id,
        version: "1." + id,
        supported_game_version: "1.9.*",
        game_custom_data: {
          replace_paths: id === "21" ? ["common/laws/"] : [],
        },
      }),
    );
  put(
    j(f.user, "content_load.json"),
    JSON.stringify({
      enabledMods: [
        { path: j(f.content, "22") + "/" },
        { path: j(f.content, "21") },
      ],
    }),
  );
  const g = {
    id: "529340",
    name: "Victoria 3",
    lib: f.lib,
    dir: f.dir,
    user: f.user,
  };
  const a = adapter(g);
  assert.equal(a.version, "1.9.4");
  assert.equal(a.vanilla, j(f.dir, "game"));
  const s = await scan(g, f.db);
  const by = Object.fromEntries(s.mods.map((m) => [m.name, m]));
  assert.equal(by["Vic 22"].pos, 1);
  assert.equal(by["Vic 21"].pos, 2);
  assert.equal(by["Vic 23"].enabled, false);
  assert.equal(by["Vic 21"].version, "1.21");
  assert.deepEqual(by["Vic 21"].replace, ["common/laws"]);
  assert.equal(by["Vic 21"].metadataState, "Parsed");
});
