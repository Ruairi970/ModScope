const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  p = require("node:path");
const C = require("../core/community"),
  fixture = require("./fixture"),
  { scan } = require("../core/scan"),
  { validate } = require("../core/graph");

const RIMSORT = JSON.stringify({
  timestamp: 1,
  rules: {
    "a.one": {
      loadAfter: { "b.two": { name: ["Two"] } },
      loadBefore: { "c.three": { name: ["Three"], comment: ["Patch"] } },
      incompatibleWith: { "d.four": { name: ["Four"] } },
      loadBottom: { value: true, comment: "Must be last." },
    },
    broken: null,
  },
});
const LOOT = `
common:
  - &warn
    type: warn
    content: 'Use {0} instead.'
plugins:
  - name: 'Alpha.esp'
    after: [ 'Beta.esp', { name: 'Gamma.esp', condition: 'active("X.esp")' } ]
    req: [ 'Beta.esp', '../skse64_loader.exe' ]
    inc: [ { name: 'Delta.esp', display: 'Delta' } ]
    msg:
      - <<: *warn
        subs: [ 'Alpha Plus' ]
      - type: say
        content: 'Only with X.'
        condition: 'active("X.esp")'
  - name: 'Zeta.*\\.esp'
    after: [ 'Alpha.esp' ]
`;

test("RimSort community rules convert to after, before, incompatible and notes", () => {
  const out = C.convert(RIMSORT, "294100", "RimSort");
  assert.equal(out.kind, "RimSort");
  const by = (t) => out.rules.filter((r) => r.type === t);
  assert.deepEqual(
    by("after").map((r) => [r.mod, r.other]),
    [["a.one", "b.two"]],
  );
  assert.equal(by("before")[0].action, "Patch");
  assert.equal(by("incompatible")[0].other, "d.four");
  assert.match(by("message")[0].text, /bottom.*Must be last/);
  assert.equal(out.skipped, 1);
  assert.throws(() => C.convert(RIMSORT, "1158310"), /RimWorld only/);
});

test("LOOT masterlist keeps plain plugin rules and skips conditions, paths and regex", () => {
  const out = C.convert(LOOT, "489830", "LOOT");
  assert.equal(out.kind, "LOOT");
  const pairs = out.rules
    .filter((r) => r.type !== "message")
    .map((r) => r.type + ":" + r.mod + ">" + r.other);
  assert.deepEqual(pairs, [
    "after:Alpha.esp>Beta.esp",
    "requires:Alpha.esp>Beta.esp",
    "incompatible:Alpha.esp>Delta.esp",
  ]);
  const notes = out.rules.filter((r) => r.type === "message");
  assert.deepEqual(
    notes.map((r) => [r.text, r.severity]),
    [["Use Alpha Plus instead.", "Low"]],
  );
  // Conditional after, the exe requirement, the conditional message and the regex plugin.
  assert.equal(out.skipped, 4);
  assert.throws(() => C.convert(LOOT, "294100"), /Skyrim/);
});

test("ModScope rules files keep valid entries for the selected game only", () => {
  const out = C.convert(
    JSON.stringify([
      { game: "1158310", mod: "1", other: "2", type: "after" },
      { game: "294100", mod: "x", other: "y", type: "after" },
      { game: "1158310", mod: "1", type: "message", text: "Hi" },
      { game: "1158310", mod: "1", type: "message" },
      { game: "1158310", mod: "1", other: "2", type: "nonsense" },
    ]),
    "1158310",
    "Mine",
  );
  assert.equal(out.rules.length, 2);
  assert.equal(out.skipped, 3);
  assert.equal(out.rules[0].source, "Mine");
  assert.throws(() => C.convert("hello: 1", "1158310"), /Unrecognised/);
});

test("built-in CK3 rules load from core/rules", () => {
  const rules = C.builtin("1158310");
  assert.ok(rules.length >= 19);
  assert.ok(rules.every((r) => r.game === "1158310" && r.source));
  assert.deepEqual(require("../core/ck3").rules, rules);
  assert.deepEqual(C.builtin("999"), []);
});

test("sources are stored, listed, downloaded and removed per game", async (ctx) => {
  const dir = fs.mkdtempSync(p.join(os.tmpdir(), "ms-community-"));
  ctx.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let list = C.add(dir, "294100", { name: "Rim", text: RIMSORT });
  assert.equal(list.length, 1);
  assert.equal(list[0].count, 4);
  assert.equal(list[0].rules, undefined);
  assert.equal(C.load(dir, "294100").length, 4);
  assert.ok(C.load(dir, "294100").every((r) => r.community));
  assert.deepEqual(C.load(dir, "1158310"), []);
  // Adding the same name replaces it.
  C.add(dir, "294100", { name: "Rim", text: RIMSORT });
  assert.equal(C.list(dir, "294100").length, 1);
  const fake = async (url) => ({
    ok: true,
    status: 200,
    text: async () => RIMSORT,
  });
  list = await C.fetchSource(
    dir,
    "294100",
    { name: "Web", url: "https://example.test/rules.json" },
    fake,
  );
  assert.equal(list.length, 2);
  assert.equal(list[1].url, "https://example.test/rules.json");
  await assert.rejects(
    C.fetchSource(dir, "294100", { name: "x", url: "http://a" }, fake),
    /https/,
  );
  assert.throws(
    () => C.add(dir, "294100", { name: "Empty", text: "[]" }),
    /No usable rules/,
  );
  assert.equal(C.remove(dir, "294100", "Rim").length, 1);
  assert.ok(C.suggested("294100").length);
});

test("local message rules validate", () => {
  assert.equal(
    validate([{ game: "1", mod: "a", type: "message", text: "Note" }]).length,
    1,
  );
  assert.throws(() => validate([{ game: "1", mod: "a", type: "message" }]));
});

test("scan applies community rules, notes and local overrides", async (ctx) => {
  const f = fixture();
  ctx.after(() => fs.rmSync(f.root, { recursive: true, force: true }));
  C.add(p.dirname(f.db), "1158310", {
    name: "Shared",
    text: JSON.stringify([
      { game: "1158310", mod: "1", other: "777", type: "requires" },
      { game: "1158310", mod: "1", other: "3", type: "incompatible" },
      {
        game: "1158310",
        mod: "3",
        type: "message",
        severity: "Low",
        text: "Known to break the map. Use the 2.0 release.",
      },
    ]),
  });
  let s = await scan(f.g, f.db);
  const titles = s.findings.map((x) => x.title);
  assert.ok(titles.some((t) => /Missing or external requirement: 777/.test(t)));
  const note = s.findings.find((x) => x.category === "Advice");
  assert.match(note.title, /^Community note • Known to break the map\.$/);
  assert.equal(note.severity, "Low");
  assert.ok(s.findings.some((x) => x.category === "Incompatible"));
  // A local rule about the same pair replaces the community one.
  f.g.rules = [{ game: "1158310", mod: "1", other: "3", type: "optional" }];
  s = await scan(f.g, f.db);
  assert.ok(!s.findings.some((x) => x.category === "Incompatible"));
  assert.ok(
    s.findings.some((x) =>
      /Missing or external requirement: 777/.test(x.title),
    ),
  );
});
