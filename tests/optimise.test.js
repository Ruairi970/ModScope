const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("fs"),
  os = require("os"),
  crypto = require("crypto"),
  { join: j, dirname } = require("path");
const { optimise } = require("../core/optimise"),
  { measure, spam, loadTimes, loadCard } = require("../core/optimise/logs"),
  { loadOrder } = require("../core/optimise/order"),
  fixture = require("./fixture"),
  { scan } = require("../core/scan");

function tree(files) {
  const root = fs.mkdtempSync(j(os.tmpdir(), "ms-opt-"));
  for (const [path, text] of Object.entries(files)) {
    fs.mkdirSync(dirname(j(root, path)), { recursive: true });
    fs.writeFileSync(j(root, path), text);
  }
  return root;
}
// Snapshot of every path, size, mtime and hash under a folder.
function state(root) {
  const out = [];
  (function walk(d) {
    for (const n of fs.readdirSync(d).sort()) {
      const f = j(d, n),
        s = fs.lstatSync(f);
      if (s.isDirectory()) walk(f);
      else
        out.push([
          f,
          s.size,
          s.mtimeMs,
          crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex"),
        ]);
    }
  })(root);
  return JSON.stringify(out);
}
const mod = (name, path, extra = {}) => ({
  name,
  id: name,
  path,
  enabled: true,
  dependants: [],
  needs: [],
  ...extra,
});

test("CK3: a mod whose every file is replaced by later mods is suggested, others are not", async () => {
  const a = tree({
      "descriptor.mod": 'name="A"',
      "thumbnail.png": "a",
      "common/x.txt": "x = 1",
      "gfx/y.dds": "a-texture",
    }),
    b = tree({ "common/x.txt": "x = 2", "other.txt": "b" }),
    c = tree({ "gfx/y.dds": "c-texture" }),
    d = tree({ "common/x.txt": "x = 3", "unique.txt": "d" }),
    e = tree({ "common/x.txt": "x = 4" });
  const mods = [
    mod("A", a, { pos: 1 }),
    mod("B", b, { pos: 2 }),
    mod("C", c, { pos: 3 }),
    mod("D", d, { pos: 4 }), // has a unique file: not fully replaced
    mod("E", e, { pos: 5, dependants: [] }),
  ];
  const r = await optimise({ mods, gameId: "1158310", order: {} }, null);
  const shadow = r.cards.filter((x) => x.kind === "shadowed");
  assert.deepEqual(
    shadow.map((x) => x.target),
    [0],
  );
  assert.equal(shadow[0].tone, "suggestion");
  assert.match(shadow[0].evidence.join(" "), /E \(position 5\)/);
  assert.match(shadow[0].evidence.join(" "), /C \(position 3\)/);
  // B's common/x.txt is replaced, other.txt is not.
  // Required mods and mods with replace_path are never suggested.
  mods[0].dependants = [4];
  let again = await optimise({ mods, gameId: "1158310", order: {} }, null);
  assert.equal(again.cards.filter((x) => x.kind === "shadowed").length, 0);
  mods[0].dependants = [];
  mods[0].replace = ["common"];
  again = await optimise({ mods, gameId: "1158310", order: {} }, null);
  assert.equal(again.cards.filter((x) => x.kind === "shadowed").length, 0);
});

test("Shadowing is not inferred without a known order or outside CK3", async () => {
  const a = tree({ "x.txt": "1" }),
    b = tree({ "x.txt": "2" });
  let r = await optimise(
    { mods: [mod("A", a), mod("B", b)], gameId: "1158310", order: {} },
    null,
  );
  assert.equal(r.cards.filter((x) => x.kind === "shadowed").length, 0);
  assert.ok(r.notes.some((x) => /load order is unknown/.test(x)));
  r = await optimise(
    {
      mods: [mod("A", a, { pos: 1 }), mod("B", b, { pos: 2 })],
      gameId: "294100",
      order: {},
    },
    null,
  );
  assert.equal(r.cards.filter((x) => x.kind === "shadowed").length, 0);
});

test("Duplicate mods: re-uploads and included packs, blocked when required", async () => {
  const files = { "Defs/a.xml": "<a/>", "Textures/t.png": "png" };
  const a = tree(files),
    b = tree(files),
    pack = tree({ ...files, "Defs/extra.xml": "<b/>" }),
    near = tree({ "Defs/a.xml": "<A/>", "Textures/t.png": "png" });
  const mods = [
    mod("Original", a),
    mod("Reupload", b),
    mod("Pack", pack),
    mod("Near", near),
  ];
  const r = await optimise({ mods, gameId: "294100", order: {} }, null);
  const dup = r.cards.filter((x) => x.kind === "duplicate");
  assert.ok(dup.some((x) => /Identical copies/.test(x.title)));
  assert.ok(dup.some((x) => /inside Pack/.test(x.title)));
  // Same sizes but different bytes is never a duplicate.
  assert.ok(!dup.some((x) => x.mods.includes(3)));
  // Other providers with different content make the RimWorld suggestion medium risk.
  assert.ok(dup.every((x) => x.confidence === "Medium"));
  // If the pack declares the original as a requirement, keep both.
  mods[0].dependants = [2];
  mods[1].dependants = [2];
  const r2 = await optimise({ mods, gameId: "294100", order: {} }, null);
  const inside = r2.cards.filter(
    (x) => x.kind === "duplicate" && /inside Pack/.test(x.title),
  );
  assert.ok(inside.length);
  assert.ok(inside.every((x) => x.tone === "info" && x.target === null));
});

test("Heavy assets and load size are reported with shares", async () => {
  const big = tree({ "gfx/huge.tga": Buffer.alloc(9 * 1024 * 1024, 1) }),
    small = tree({ "common/x.txt": "x" });
  const r = await optimise(
    { mods: [mod("Big", big), mod("Small", small)], gameId: "0", order: {} },
    null,
  );
  const sizeCard = r.cards.find((x) => x.kind === "size");
  assert.match(sizeCard.evidence[0], /^Big · 9\.0 MB \(100\.0% of total/);
  const assets = r.cards.find((x) => x.kind === "assets");
  assert.match(assets.evidence[0], /huge\.tga · Big · uncompressed/);
});

test("Log spam is grouped per mod and ignores messages naming many mods", () => {
  const m = (i, strength = "Strong") => ({
    i,
    strength,
    activation: "Enabled",
  });
  const session = {
    groups: [
      { key: "error in a", count: 5000, matches: [m(0)] },
      { key: "error in a again", count: 30, matches: [m(0)] },
      { key: "weak only", count: 900, matches: [m(1, "Weak")] },
      { key: "too few", count: 3, matches: [m(1)] },
      { key: "many", count: 100, matches: [m(0), m(1), m(2), m(3)] },
    ],
  };
  const mods = ["A", "B", "C", "D"].map((x) => ({ name: x }));
  const { cards } = spam(session, mods);
  assert.equal(cards[0].title, "5,030 repeated log errors • A");
  assert.equal(cards[0].tone, "suggestion");
  assert.ok(!cards.some((x) => / • B$/.test(x.title)));
  assert.match(cards.at(-1).title, /1,000 repeated log errors not linked/);
});

test("Load time is measured from timestamps to a loading-finished marker", () => {
  const dir = tree({
    "debug.log":
      "[23:59:50][x.cpp:1]: Starting up\n[23:59:59][x.cpp:2]: Mods\n[00:00:20][x.cpp:3]: Loading finished\n",
    "Launch.log":
      "[0000.10] Init: Version 1\n[0042.60] Log: Game class is 'XComShell'\n",
    "Player.log": "no timestamps\nLoading finished\n",
  });
  assert.equal(measure(j(dir, "debug.log")).seconds, 30);
  const x = measure(j(dir, "Launch.log"));
  assert.equal(x.seconds, 42.5);
  assert.equal(x.marker, "Main menu (XComShell) reached");
  assert.equal(measure(j(dir, "Player.log")), null);
});

test("Load time explains a launch that crashed before the main menu", () => {
  const dir = tree({
    "debug.log":
      "[10:00:00][x.cpp:1]: Starting up\n[10:00:09][x.cpp:2]: Mods\n[10:00:20][x.cpp:3]: Unhandled exception\n",
  });
  const times = loadTimes([j(dir, "debug.log")]);
  assert.equal(times.length, 0);
  const note = loadCard(times, [], "1158310").notes[0];
  assert.match(note, /never reached the main menu/);
  assert.match(note, /crashed/);
  assert.doesNotMatch(note, /no log/);
  // A finished launch that is newer replaces the note.
  const ok = { file: "x", seconds: 5, modified: Date.now() + 1e6 };
  assert.deepEqual(
    loadCard(Object.assign([ok], { unfinished: times.unfinished })).notes,
    [],
  );
});

test("Load order card counts rules the current order breaks and the proposal fixes", () => {
  const mods = ["A", "B", "C"].map((name, i) => ({
    name,
    enabled: true,
    pos: i + 1,
  }));
  const s = {
    mods,
    order: {
      edges: [
        { from: 2, to: 0, type: "requires", mandatory: true },
        { from: 0, to: 1, type: "after" },
        { from: 1, to: 2, type: "incompatible" },
      ],
      result: [2, 0, 1],
      preview: [],
    },
  };
  const [card] = loadOrder(s).cards;
  assert.equal(card.title, "1 of 2 ordering rules are not met (1 required)");
  assert.match(card.why, /meets 1 of the 1 rules/);
  s.order.result = null;
  assert.equal(loadOrder(s).cards[0].tone, "warning");
});

test("A full report on a scanned library changes no file", async () => {
  const { g, db, root, log } = fixture();
  const s = await scan(g, db);
  const before = state(root);
  const r = await optimise(s, null, { logs: [log] });
  assert.ok(r.files > 0);
  assert.ok(Array.isArray(r.cards));
  assert.equal(state(root), before);
});
