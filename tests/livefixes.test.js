// Regression tests for problems found testing against a real CK3 1.19 modpack
// (128 enabled mods, managed by Irony). Synthetic fixtures shaped like those files.
const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("fs"),
  os = require("os"),
  { join: j } = require("path");
const fixture = require("./fixture"),
  { scan } = require("../core/scan"),
  { diagnose } = require("../core/diagnostics"),
  { merge } = require("../core/patch/merge"),
  irony = require("../core/managers/irony"),
  Trials = require("../ui/trials");

// A Workshop folder with no descriptor.mod, described only by mod/ugc_<id>.mod, as
// Steam leaves some CK3 mods. Mod 1 requires it by a slightly different title.
function ck3() {
  let t = fixture();
  t.put(
    j(t.content, "77/common/b.txt"),
    "steel = 1",
  );
  t.put(
    j(t.user, "mod/ugc_77.mod"),
    'name="Valyrian Steel"\nversion="1.0"\nsupported_version="1.19.*"\npath="' +
      j(t.content, "77").replaceAll("\\", "/") +
      '"\nremote_file_id="77"\n',
  );
  t.put(
    j(t.content, "1/descriptor.mod"),
    'name="Kingdom 1"\nremote_file_id="1"\ndependencies={ "Valyrian Steel (VS)" }\n',
  );
  t.put(
    j(t.user, "dlc_load.json"),
    JSON.stringify({
      enabled_mods: [
        "mod/ugc_77.mod",
        "mod/ugc_2.mod",
        "mod/ugc_1.mod",
        "mod/ugc_3.mod",
      ],
    }),
  );
  t.put(
    j(t.dir, "launcher/launcher-settings.json"),
    '\uFEFF{ "rawVersion": "1.19.0.6", "version": "Scythe v1.19.0.6" }',
  );
  return t;
}

test("CK3 Workshop folder without descriptor.mod takes its name from mod/ugc_<id>.mod", async () => {
  let t = ck3(),
    s = await scan(t.g, t.db),
    m = s.mods.find((x) => x.workshop === "77");
  assert.equal(m.name, "Valyrian Steel");
  assert.equal(m.pos, 1);
  assert.ok(m.alias.includes("mod/ugc_77.mod"));
});

test("CK3 game version is read from the launcher settings", async () => {
  let t = ck3(),
    s = await scan(t.g, t.db);
  assert.equal(s.version, "1.19.0.6");
});

test("a requirement written with an extra (tag) still finds the loaded mod", async () => {
  let t = ck3(),
    s = await scan(t.g, t.db);
  assert.ok(
    !s.findings.some((f) => /Missing or external requirement/.test(f.title)),
    s.findings.map((f) => f.title).join("\n"),
  );
  assert.ok(
    s.findings.some((f) =>
      /Requirement matched by similar name • Valyrian Steel \(VS\)/.test(
        f.title,
      ),
    ),
  );
});

test("a crash log from another game version is flagged", async () => {
  let t = ck3(),
    s = await scan(t.g, t.db),
    log = j(t.user, "crashes/ck3_1/exception.txt");
  t.put(log, "Version: 1.21.2\nUnhandled Exception C0000005 (ACCESS_VIOLATION)\n");
  let r = await diagnose([log], s),
    g = r.groups.find((x) => x.category === "Game version mismatch");
  assert.ok(g, r.groups.map((x) => x.key).join("\n"));
  assert.match(g.key, /1\.21\.2.*1\.19\.0\.6/);
});

test("CK3 whole-file merge: an entry a later copy dropped is a removal, not Safe", () => {
  const v = (x) => ({ norm: x, text: x });
  let early = new Map([
      ["a", v("a = 1")],
      ["b", v("b = 1")],
    ]),
    // The compatch empties the file on purpose.
    late = new Map();
  let union = merge(null, [
    { mod: "lov", map: early },
    { mod: "compatch", map: late },
  ]);
  assert.ok(union.every((e) => e.state === "single"));
  let whole = merge(
    null,
    [
      { mod: "lov", map: early },
      { mod: "compatch", map: late },
    ],
    { wholeFile: true },
  );
  assert.deepEqual(
    whole.map((e) => e.state),
    ["conflict", "conflict"],
  );
  // A key only the later copy adds is still one-sided.
  let added = merge(
    null,
    [
      { mod: "a", map: new Map() },
      { mod: "b", map: new Map([["c", v("c = 1")]]) },
    ],
    { wholeFile: true },
  );
  assert.equal(added[0].state, "single");
});

test("Irony collections are read from Irony's own database", () => {
  let dir = fs.mkdtempSync(j(os.tmpdir(), "ms-irony-"));
  fs.writeFileSync(
    j(dir, "Database_1.28.json"),
    JSON.stringify([
      { Type: "AppState", Name: "AppState", Value: {} },
      {
        Type: "IEnumerable<IronyModManager.Models.ModCollection>",
        Name: "ModCollection",
        Value: [
          {
            Game: "CrusaderKings3",
            IsSelected: false,
            Name: "Old",
            Mods: ["mod/ugc_1.mod"],
            ModIds: [{ ParadoxId: null, SteamId: 1 }],
          },
          {
            Game: "CrusaderKings3",
            IsSelected: true,
            Name: "ASOIAF",
            Mods: ["mod/ugc_77.mod", "mod/ugc_2.mod"],
            ModIds: [
              { ParadoxId: null, SteamId: 77 },
              { ParadoxId: null, SteamId: 2 },
            ],
          },
          { Game: "Stellaris", IsSelected: true, Name: "Space", Mods: [] },
        ],
      },
    ]),
  );
  let ctx = { ironyData: dir, gameId: "1158310" },
    all = irony.listPlaysets(ctx);
  assert.ok(all.ok);
  assert.deepEqual(
    all.playsets.map((x) => [x.name, x.active, x.modCount]),
    [
      ["Old", false, 1],
      ["ASOIAF", true, 2],
    ],
  );
  let a = irony.activePlayset(ctx);
  assert.equal(a.playset.name, "ASOIAF");
  assert.deepEqual(
    a.playset.mods.map((m) => [m.position, m.steamId, m.descriptor]),
    [
      [1, "77", "mod/ugc_77.mod"],
      [2, "2", "mod/ugc_2.mod"],
    ],
  );
  assert.equal(
    irony.activePlayset({ ironyData: j(dir, "none") }).ok,
    false,
  );
});

test("Stability Lab verification is not blocked by scan size-limit notes", () => {
  const mod = (name, pos) => ({ name, pos, path: "/m/" + name, enabled: true });
  let s = {
      mods: [mod("A", 1), mod("B", 2)],
      order: { invalid: [] },
      configs: ["dlc_load.json"],
      errors: [],
    },
    fresh = {
      ...s,
      mods: s.mods.map((m) => ({ ...m })),
      errors: ["Index limits reached: dna_data too large"],
    };
  assert.equal(Trials.verify(s, fresh, [0, 1]).status, "Automatically verified");
  fresh.errors.push("Active list entry has no indexed provider: mod/ugc_9.mod");
  assert.equal(Trials.verify(s, fresh, [0, 1]).status, "Unavailable");
});
