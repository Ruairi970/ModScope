// Patch Builder, CK3 object level: field-level merges inside one definition,
// conflicts across different file names, localisation replace, encodings and the
// strict output checks. Fixtures are shaped like real CK3 1.19 content (traits,
// buildings, events with options, defines, AGOT-style submods); no game runs.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("fs"),
  os = require("os"),
  { join: j } = require("path");
const { scan } = require("../core/scan");
const patch = require("../core/patch");
const job = require("../core/patch/job");
const deep = require("../core/patch/deep");
const rules = require("../core/patch/ck3rules");
const { decode, problems } = require("../core/patch/encoding");
const validate = require("../core/patch/validate");
const tiger = require("../core/patch/tiger");
const objects = require("../core/patch/objects");
const fixture = require("./fixture");

const review = (plan, parent, extra = {}) => ({
  parent,
  selected: plan.ops.filter((x) => x.tier === "Safe").map((x) => x.id),
  inputs: Object.fromEntries(
    plan.ops.map((x) => [x.id, x.inputs.map((i) => i.h)]),
  ),
  choices: {},
  ...extra,
});
function library(names, extra = {}) {
  let t = fixture();
  for (let [id, name] of Object.entries(names))
    t.put(
      j(t.content, id, "descriptor.mod"),
      'name="' + name + '"\nremote_file_id="' + id + '"\n' + (extra[id] || ""),
    );
  t.put(
    j(t.user, "dlc_load.json"),
    JSON.stringify({
      enabled_mods: ["mod/ugc_1.mod", "mod/ugc_2.mod", "mod/ugc_3.mod"],
    }),
  );
  return t;
}
const out = () => fs.mkdtempSync(j(os.tmpdir(), "ms-out-"));
const passed = (r) => assert.ok(r.ok, JSON.stringify(r.checks, null, 1));

// Vanilla-shaped trait and event used below.
const BRAVE =
  "brave = {\n\tindex = 3\n\tdiplomacy = 0\n\tmartial = 2\n\tprowess = 3\n\topposites = { craven }\n\tdesc = {\n\t\tfirst_valid = {\n\t\t\tdesc = trait_brave_desc\n\t\t}\n\t}\n}\n";
const EVENT =
  "namespace = agot_dragon\n\nagot_dragon.0001 = {\n\ttype = character_event\n\ttitle = agot_dragon.0001.t\n\ttrigger = { is_adult = yes }\n\timmediate = { add_gold = 5 }\n\toption = {\n\t\tname = agot_dragon.0001.a\n\t\tadd_prestige = 10\n\t}\n\toption = {\n\t\tname = agot_dragon.0001.b\n\t\tadd_piety = 5\n\t}\n}\n";

test("deep merge: different fields of one definition combine, verbatim", () => {
  let a = BRAVE.replace("diplomacy = 0", "diplomacy = 1 # Valyrian Steel");
  let b = BRAVE.replace("prowess = 3", "prowess = 5").replace(
    "opposites = { craven }",
    "opposites = { craven }\n\tshown_in_ruler_designer = no",
  );
  let r = deep.merge3(BRAVE, [
    { mod: "A", text: a },
    { mod: "B", text: b },
  ]);
  assert.ok(r.ok, r.reason);
  assert.equal(r.assisted, false);
  assert.match(r.value.text, /diplomacy = 1\n/);
  assert.match(r.value.text, /prowess = 5/);
  assert.match(r.value.text, /craven \}\n\tshown_in_ruler_designer = no/);
  assert.deepEqual(deep.lost(BRAVE, a, r.value.text), []);
  assert.deepEqual(deep.lost(BRAVE, b, r.value.text), []);
  // The same field changed two ways is never guessed.
  let c = deep.merge3(BRAVE, [
    { mod: "A", text: a },
    { mod: "B", text: BRAVE.replace("diplomacy = 0", "diplomacy = 2") },
  ]);
  assert.equal(c.ok, false);
});

test("deep merge: event options match by name; removals and effects are flagged", () => {
  let ev = EVENT.split("\n\n")[1];
  let a = ev.replace("add_prestige = 10", "add_prestige = 20");
  let b = ev.replace(
    "add_piety = 5\n",
    "add_piety = 5\n\t\tadd_character_flag = dragon_seen\n",
  );
  let r = deep.merge3(ev, [
    { mod: "A", text: a },
    { mod: "B", text: b },
  ]);
  assert.ok(r.ok, r.reason);
  assert.match(r.value.text, /add_prestige = 20/);
  assert.match(r.value.text, /dragon_seen/);
  assert.equal(r.assisted, false, "separate options do not interleave");
  // Both mods add effects to `immediate`: kept, but the user confirms the order.
  let c = deep.merge3(ev, [
    {
      mod: "A",
      text: ev.replace("add_gold = 5", "add_gold = 5 add_prestige = 1"),
    },
    {
      mod: "B",
      text: ev.replace("add_gold = 5", "add_gold = 5 add_piety = 1"),
    },
  ]);
  assert.ok(c.ok);
  assert.equal(c.assisted, true);
  assert.match(c.notes.join(), /order they run/);
  // A removed field is kept removed but flagged.
  let d = deep.merge3(ev, [
    { mod: "A", text: ev.replace("\ttrigger = { is_adult = yes }\n", "") },
    { mod: "B", text: a },
  ]);
  assert.ok(d.ok);
  assert.equal(d.assisted, true);
  assert.doesNotMatch(d.value.text, /is_adult/);
});

test("deep merge: if/else chains, bare lists and tagged colours stay whole", () => {
  let base = "x = {\n\tif = { limit = { a = b } c = d }\n\telse = { e = f }\n}";
  let r = deep.merge3(base, [
    { mod: "A", text: base.replace("c = d", "c = g") },
    { mod: "B", text: base.replace("e = f", "e = h") },
  ]);
  assert.equal(r.ok, false);
  let col = "c = {\n\tcolor = rgb { 10 20 30 }\n\ttags = { a b }\n}";
  let m = deep.merge3(col, [
    { mod: "A", text: col.replace("rgb { 10 20 30 }", "rgb { 1 2 3 }") },
    { mod: "B", text: col.replace("a b", "a b c") },
  ]);
  assert.ok(m.ok, m.reason);
  assert.match(m.value.text, /rgb \{ 1 2 3 \}/);
  assert.match(m.value.text, /\{ a b c \}/);
  assert.throws(() => deep.tree("a = { b = c"));
  assert.throws(() => deep.tree("a = b }"));
});

test("CK3 rules: load order, version gates, no partial-override prefixes", () => {
  assert.equal(rules.PREFIXES, false);
  assert.ok(
    rules.compareLoad("common/traits/00_traits.txt", "common/traits/01_x.txt") <
      0,
  );
  assert.ok(
    rules.compareLoad("common/traits/Z.txt", "common/traits/a.txt") < 0,
  );
  assert.ok(
    rules.compareLoad("common/traits/sub/a.txt", "common/traits/zz.txt") < 0,
  );
  assert.equal(
    rules.precedence("history/characters/x.txt", "1.19.0.5").rule,
    "Duplicate",
  );
  assert.equal(
    rules.precedence("history/characters/x.txt", "1.20.1").rule,
    "Priority",
  );
  assert.equal(rules.precedence("history/titles/x.txt").rule, "Appended");
  assert.equal(rules.precedence("history/titles/x.txt").encoding, "detect");
  assert.equal(
    rules.precedence("localization/english/replace/x_l_english.yml").rule,
    "Last wins",
  );
  assert.equal(rules.precedence("common/defines/x.txt").object, "defines");
  assert.equal(rules.precedence("common/landed_titles/x.txt").object, null);
  assert.equal(
    rules.locLang("localization/english/a_l_english.yml"),
    "english",
  );
  assert.equal(rules.locLang("localization/english/a_english.yml"), null);
});

test("encoding: history without a BOM is Windows-1252; output needs one BOM", () => {
  let cp = Buffer.from([0x6e, 0x61, 0x6d, 0x65, 0x3d, 0x22, 0xc9, 0x22]); // name="É"
  assert.equal(decode(cp, "history/titles/k_x.txt").text, 'name="É"');
  assert.equal(decode(cp, "history/titles/k_x.txt").encoding, "windows-1252");
  assert.throws(() => decode(cp, "common/traits/x.txt"), /Not valid UTF-8/);
  let ok = Buffer.concat([
    Buffer.from([0xef, 0xbb, 0xbf]),
    Buffer.from("a = b"),
  ]);
  assert.deepEqual(problems(ok, "common/x.txt"), []);
  assert.deepEqual(problems(Buffer.from("a = b"), "common/x.txt"), [
    "no UTF-8 byte order mark",
  ]);
});

test("object level: two mods change one vanilla trait in different files", async () => {
  let t = library({
    1: "A Game of Thrones",
    2: "Valyrian Steel",
    3: "Better Knights",
  });
  t.put(j(t.dir, "game/common/traits/00_traits.txt"), BRAVE);
  t.put(
    j(t.content, "2", "common/traits/vs_traits.txt"),
    "\uFEFF" + BRAVE.replace("diplomacy = 0", "diplomacy = 1"),
  );
  t.put(
    j(t.content, "3", "common/traits/bk_traits.txt"),
    BRAVE.replace("prowess = 3", "prowess = 6"),
  );
  let s = await scan(t.g, t.db);
  let plan = patch.plan(s, t.g);
  let op = plan.ops.find((x) => x.target === "object/trait/brave");
  assert.ok(op, JSON.stringify(plan.report));
  assert.equal(op.tier, "Safe");
  assert.equal(op.out, "common/traits/zzzz_modscope_patch.txt");
  // File order, not playset order: vs_traits.txt sorts after bk_traits.txt, so
  // Valyrian Steel's copy wins although Better Knights loads later.
  assert.match(
    op.reason,
    /Valyrian Steel \(common\/traits\/vs_traits.txt\) now/,
  );
  assert.equal(op.explain[0].state, "merged");
  assert.ok(op.explain[0].diff.includes("+\tdiplomacy = 1"));
  let row = plan.objects.find((x) => x.key === "brave");
  assert.equal(row.winner, "Valyrian Steel (common/traits/vs_traits.txt)");
  assert.equal(row.defs[0], "the game (common/traits/00_traits.txt)");
  let r = await job.build(
    s,
    t.g,
    review(plan, out(), { selected: [op.id] }),
    t.db,
  );
  passed(r);
  let text = fs.readFileSync(j(r.dir, op.out), "utf8");
  assert.ok(text.startsWith("\uFEFF#"));
  assert.match(text, /diplomacy = 1/);
  assert.match(text, /prowess = 6/);
  for (let name of [
    "Coverage • trait brave",
    "Loads last • common/traits/zzzz_modscope_patch.txt",
    "Patch wins its objects",
    "Encoding",
    "No new references",
  ])
    assert.ok(
      r.checks.some((c) => c.name === name && c.ok),
      name,
    );
});

test("object level: a later unchanged copy no longer hides a define change", async () => {
  let t = library({ 1: "Kingdom 1", 2: "Kingdom 2", 3: "Kingdom 3" });
  t.put(
    j(t.dir, "game/common/defines/00_defines.txt"),
    'NGame = {\n\tEND_DATE = "1453.1.1"\n\tSTART_DATE = "867.1.1"\n}\n',
  );
  t.put(
    j(t.content, "1", "common/defines/agot_defines.txt"),
    'NGame = {\n\tEND_DATE = "9999.1.1"\n}\n',
  );
  t.put(
    j(t.content, "3", "common/defines/zz_k3_defines.txt"),
    'NGame = {\n\tEND_DATE = "1453.1.1"\n}\n',
  );
  let s = await scan(t.g, t.db);
  let plan = patch.plan(s, t.g);
  let op = plan.ops.find((x) => x.target === "object/define/ngame/end_date");
  assert.ok(op, JSON.stringify(plan.report));
  assert.equal(op.tier, "Safe");
  assert.equal(op.title, "define NGame.END_DATE");
  let r = await job.build(
    s,
    t.g,
    review(plan, out(), { selected: [op.id] }),
    t.db,
  );
  passed(r);
  let text = fs.readFileSync(
    j(r.dir, "common/defines/zzzz_modscope_patch.txt"),
    "utf8",
  );
  assert.match(text, /NGame = \{\n\tEND_DATE = "9999.1.1"\n\}/);
  assert.doesNotMatch(text, /START_DATE/);
});

test("object level: events keep their namespace; overlapping changes are a choice", async () => {
  let t = library({
    1: "A Game of Thrones",
    2: "Dragon Hatching",
    3: "Kingdom 3",
  });
  t.put(j(t.content, "1", "events/agot_dragon_events.txt"), EVENT);
  t.put(
    j(t.content, "2", "events/dh_agot_dragon_events.txt"),
    EVENT.replace("add_prestige = 10", "add_prestige = 25"),
  );
  t.put(
    j(t.content, "3", "events/k3_dragon_events.txt"),
    EVENT.replace("add_prestige = 10", "add_prestige = 50"),
  );
  let s = await scan(t.g, t.db);
  let op = patch
    .plan(s, t.g)
    .ops.find((x) => x.target === "object/event/agot_dragon.0001");
  assert.ok(op);
  // No game copy and no shared parent requirement: the user picks.
  assert.equal(op.tier, "Assisted");
  assert.equal(op.choices[0].options.length, 3);
  assert.ok(op.choices[0].options.find((o) => o.current).mods.includes("3"));
  let r = await job.build(
    s,
    t.g,
    review({ ops: [op] }, out(), {
      selected: [op.id],
      choices: { [op.id]: { "agot_dragon.0001": "2" } },
    }),
    t.db,
  );
  passed(r);
  let text = fs.readFileSync(
    j(r.dir, "events/zzzz_modscope_patch.txt"),
    "utf8",
  );
  assert.match(text, /^\uFEFF#[^]*\nnamespace = agot_dragon\n/);
  assert.match(text, /add_prestige = 25/);
});

test("object level: a parent mod both submods require is the original", async () => {
  let t = library(
    {
      1: "A Game of Thrones",
      2: "AGOT More Bloodlines",
      3: "AGOT Extra Traits",
    },
    {
      2: 'dependencies={ "A Game of Thrones" }\n',
      3: 'dependencies={ "A Game of Thrones" }\n',
    },
  );
  let agot = BRAVE.replace("brave", "agot_dragonrider").replace(
    "index = 3",
    "index = 900",
  );
  t.put(j(t.content, "1", "common/traits/agot_traits.txt"), agot);
  t.put(
    j(t.content, "2", "common/traits/amb_traits.txt"),
    agot.replace("martial = 2", "martial = 4"),
  );
  t.put(
    j(t.content, "3", "common/traits/aet_traits.txt"),
    agot.replace("prowess = 3", "prowess = 8"),
  );
  let s = await scan(t.g, t.db);
  let op = patch
    .plan(s, t.g)
    .ops.find((x) => x.target === "object/trait/agot_dragonrider");
  assert.ok(op);
  assert.equal(op.tier, "Safe");
  assert.match(
    op.reason,
    /A Game of Thrones's definition, which every other copy's mod requires/,
  );
  let r = await job.build(
    s,
    t.g,
    review({ ops: [op] }, out(), { selected: [op.id] }),
    t.db,
  );
  passed(r);
  let text = fs.readFileSync(j(r.dir, op.out), "utf8");
  assert.match(text, /martial = 4/);
  assert.match(text, /prowess = 8/);
});

test("object level: types that combine or duplicate are reported, not patched", async () => {
  let t = library({ 1: "Kingdom 1", 2: "Kingdom 2", 3: "Kingdom 3" });
  t.put(
    j(t.content, "1", "history/characters/k1.txt"),
    "163 = {\n\tname = Aegon\n}\n",
  );
  t.put(
    j(t.content, "2", "history/characters/k2.txt"),
    "163 = {\n\tname = Aemon\n}\n",
  );
  t.put(
    j(t.content, "1", "common/on_action/k1.txt"),
    "on_birthday = { trigger = { a = b } }\n",
  );
  t.put(
    j(t.content, "2", "common/on_action/k2.txt"),
    "on_birthday = { trigger = { a = c } }\n",
  );
  let s = await scan(t.g, t.db);
  let plan = patch.plan(s, t.g);
  assert.ok(
    !plan.ops.some((x) => /object\/(character|on_action)/.test(x.target)),
  );
  let ch = plan.report.find((x) => x.target === "character 163");
  assert.match(ch.reason, /second character with the same ID/);
  let oa = plan.objects.find((x) => x.type === "on_action");
  assert.equal(oa.rule, "Combined");
});

test("object level: a compatch that wins already is Resolved; @variables travel", async () => {
  let t = library({
    1: "Legacy of Valyria",
    2: "A Game of Thrones",
    3: "LoV + AGOT Compatch",
  });
  t.put(
    j(t.content, "1", "common/traits/lov_traits.txt"),
    BRAVE.replace("martial = 2", "martial = 3"),
  );
  t.put(
    j(t.content, "2", "common/traits/agot_traits.txt"),
    BRAVE.replace("martial = 2", "martial = 4"),
  );
  t.put(
    j(t.content, "3", "common/traits/zz_compatch_traits.txt"),
    BRAVE.replace("martial = 2", "martial = 7"),
  );
  // @variables: copied with the definition when every copy agrees.
  t.put(
    j(t.content, "1", "common/buildings/lov_buildings.txt"),
    "@cost = 100\nvalyrian_forge = {\n\tcost_gold = @cost\n\tlevy = 1\n}\n",
  );
  t.put(
    j(t.content, "2", "common/buildings/agot_buildings.txt"),
    "@cost = 100\nvalyrian_forge = {\n\tcost_gold = @cost\n\tlevy = 2\n}\n",
  );
  t.put(
    j(t.dir, "game/common/buildings/00_x.txt"),
    "@cost = 100\nvalyrian_forge = {\n\tcost_gold = @cost\n\tlevy = 0\n}\n",
  );
  let s = await scan(t.g, t.db);
  let plan = patch.plan(s, t.g);
  let brave = plan.report.find((x) => x.target === "trait brave");
  assert.equal(brave.tier, "Resolved");
  assert.match(brave.reason, /supersedes/);
  let forge = plan.ops.find(
    (x) => x.target === "object/building/valyrian_forge",
  );
  assert.ok(forge);
  assert.equal(forge.tier, "Assisted"); // levy changed two ways
  let r = await job.build(
    s,
    t.g,
    review({ ops: [forge] }, out(), {
      selected: [forge.id],
      choices: { [forge.id]: { valyrian_forge: "1" } },
    }),
    t.db,
  );
  passed(r);
  let text = fs.readFileSync(j(r.dir, forge.out), "utf8");
  assert.match(text, /@cost = 100\n\nvalyrian_forge/);
});

test("object level: the patch file name sorts after every other file", async () => {
  let t = library({ 1: "Kingdom 1", 2: "Kingdom 2", 3: "Kingdom 3" });
  t.put(j(t.dir, "game/common/traits/00_traits.txt"), BRAVE);
  t.put(
    j(t.content, "1", "common/traits/zzzzzz_last.txt"),
    BRAVE.replace("martial = 2", "martial = 3"),
  );
  t.put(
    j(t.content, "3", "common/traits/k3.txt"),
    BRAVE.replace("index = 3", "index = 4"),
  );
  let s = await scan(t.g, t.db);
  let op = patch
    .plan(s, t.g)
    .ops.find((x) => x.target === "object/trait/brave");
  assert.equal(op.out, "common/traits/~zzzz_modscope_patch.txt");
  let r = await job.build(
    s,
    t.g,
    review({ ops: [op] }, out(), { selected: [op.id] }),
    t.db,
  );
  passed(r);
});

test("same path: two mods change different fields of one building", async () => {
  let t = library({ 1: "Kingdom 1", 2: "Kingdom 2", 3: "Kingdom 3" });
  let path = "common/buildings/00_castle_buildings.txt";
  let castle =
    "castle_01 = {\n\tconstruction_time = 730\n\tcost_gold = 150\n\tlevy = 100\n\tgarrison = 50\n}\nwatchtower_01 = {\n\tcost_gold = 50\n}\n";
  t.put(j(t.dir, "game", path), castle);
  t.put(j(t.content, "1", path), castle.replace("levy = 100", "levy = 150"));
  t.put(
    j(t.content, "2", path),
    castle.replace("garrison = 50", "garrison = 80"),
  );
  let s = await scan(t.g, t.db);
  let op = patch.plan(s, t.g).ops.find((x) => x.target === path);
  assert.equal(op.tier, "Safe", op.reason);
  assert.equal(op.counts.merged, 1);
  assert.match(op.reason, /merged field by field/);
  let r = await job.build(
    s,
    t.g,
    review({ ops: [op] }, out(), { selected: [op.id] }),
    t.db,
  );
  passed(r);
  let text = fs.readFileSync(j(r.dir, path), "utf8");
  assert.match(text, /levy = 150/);
  assert.match(text, /garrison = 80/);
  assert.equal(text.match(/watchtower_01/g).length, 1);
});

test("same path: a parent mod's copy is the base for two submods", async () => {
  let t = library(
    { 1: "A Game of Thrones", 2: "AGOT Submod A", 3: "AGOT Submod B" },
    {
      2: 'dependencies={ "A Game of Thrones" }\n',
      3: 'dependencies={ "A Game of Thrones" }\n',
    },
  );
  let path = "common/scripted_triggers/agot_dragon_triggers.txt";
  let agot =
    "agot_can_bond_dragon = {\n\tis_adult = yes\n\thas_trait = dragonrider\n}\nagot_is_dragon = {\n\thas_trait = dragon\n}\n";
  t.put(j(t.content, "1", path), agot);
  t.put(
    j(t.content, "2", path),
    agot.replace("is_adult = yes", "is_adult = yes\n\tage >= 12"),
  );
  t.put(
    j(t.content, "3", path),
    agot.replace(
      "has_trait = dragon\n",
      "has_trait = dragon\n\tis_alive = yes\n",
    ),
  );
  let s = await scan(t.g, t.db);
  let op = patch.plan(s, t.g).ops.find((x) => x.target === path);
  assert.equal(op.tier, "Safe", op.reason);
  assert.match(op.reason, /Merged against A Game of Thrones's copy/);
  let r = await job.build(
    s,
    t.g,
    review({ ops: [op] }, out(), { selected: [op.id] }),
    t.db,
  );
  passed(r);
  let text = fs.readFileSync(j(r.dir, path), "utf8");
  assert.match(text, /age >= 12/);
  assert.match(text, /is_alive = yes/);
});

test("localisation: a submod's text that loses (first wins) goes to replace/", async () => {
  let t = library(
    { 1: "A Game of Thrones", 2: "AGOT Better Names", 3: "Kingdom 3" },
    { 2: 'dependencies={ "A Game of Thrones" }\n' },
  );
  t.put(
    j(t.content, "1", "localization/english/agot_traits_l_english.yml"),
    '\uFEFFl_english:\n agot_dragonrider:0 "Dragonrider"\n agot_other:0 "Other"\n',
  );
  t.put(
    j(t.content, "2", "localization/english/zz_abn_l_english.yml"),
    '\uFEFFl_english:\n agot_dragonrider:0 "Dragonlord"\n',
  );
  let s = await scan(t.g, t.db);
  let plan = patch.plan(s, t.g);
  let row = plan.objects.find((x) => x.key === "english/agot_dragonrider");
  assert.equal(row.rule, "First wins");
  assert.match(row.winner, /^A Game of Thrones/);
  let op = plan.ops.find((x) => x.kind === "ck3.locreplace");
  assert.ok(op);
  assert.equal(op.tier, "Assisted");
  assert.equal(
    op.out,
    "localization/replace/english/zzzz_modscope_patch_l_english.yml",
  );
  let r = await job.build(
    s,
    t.g,
    review(plan, out(), { selected: [op.id] }),
    t.db,
  );
  passed(r);
  let text = fs.readFileSync(j(r.dir, op.out), "utf8");
  assert.ok(text.startsWith("\uFEFFl_english:\n"));
  assert.match(text, /agot_dragonrider:0 "Dragonlord"/);
  assert.doesNotMatch(text, /agot_other/);
  assert.ok(r.checks.some((c) => c.name === "Localisation files" && c.ok));
});

test("output checks: descriptor version, loc header, new references", () => {
  assert.deepEqual(
    validate.descriptor(
      'version="1.0"\nname="x"\nsupported_version="1.19.*"\n',
      "1.19.0.5",
      false,
    ),
    [],
  );
  assert.match(
    validate
      .descriptor(
        'version="1.0"\nname="x"\nsupported_version="1.18.*"\n',
        "1.19.0.5",
        false,
      )
      .join(),
    /expected 1.19.\*/,
  );
  let bom = (x) =>
    Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(x)]);
  let files = new Map([
    ["descriptor.mod", 'version="1.0"\nname="x"\nsupported_version="1.19.*"\n'],
    ["localization/english/a_l_english.yml", '\uFEFFl_french:\n a:0 "b"\n'],
    [
      "common/traits/zzzz_modscope_patch.txt",
      "\uFEFFbrave = { has_trait = not_in_sources }\n",
    ],
  ]);
  let src = fs.mkdtempSync(j(os.tmpdir(), "ms-src-"));
  fs.writeFileSync(j(src, "a.txt"), "brave = { diplomacy = 1 }\n");
  let checks = validate.check({
    files,
    launcher: files.get("descriptor.mod") + 'path="mod/x"\n',
    version: "1.19.0.5",
    sources: new Map([
      [
        "common/traits/zzzz_modscope_patch.txt",
        [{ file: j(src, "a.txt"), path: "common/traits/a.txt" }],
      ],
    ]),
    read: (path) =>
      path === "descriptor.mod"
        ? Buffer.from(files.get(path))
        : bom(files.get(path).slice(1)),
  });
  let by = Object.fromEntries(checks.map((c) => [c.name, c]));
  assert.equal(by["Localisation files"].ok, false);
  assert.equal(by["No new references"].ok, false);
  assert.match(by["No new references"].detail, /not_in_sources/);
  assert.equal(by.Descriptor.ok, true);
  assert.equal(by.Encoding.ok, true);
});

test("ck3-tiger: structural reports fail, copied-text advice does not", async () => {
  let dir = "/tmp/patch";
  let at = (path) => [{ path, fullpath: dir + "/" + path, linenr: 1 }];
  let soft = tiger.judge(
    [
      {
        severity: "warning",
        key: "missing-localization",
        message: "m",
        locations: at("common/traits/zzzz_modscope_patch.txt"),
      },
      {
        severity: "error",
        key: "parse-error",
        message: "p",
        locations: [{ path: "x", fullpath: "/elsewhere/x" }],
      },
    ],
    dir,
  );
  assert.equal(soft[0].ok, true);
  assert.match(soft[0].detail, /1 other reports/);
  let hard = tiger.judge(
    [
      {
        severity: "error",
        key: "brace-error",
        message: "b",
        locations: at("events/x.txt"),
      },
    ],
    dir,
  );
  assert.equal(hard[0].ok, false);
  assert.match(
    tiger.conf([{ path: "/m/agot" }]),
    /load_mod = \{\n\tlabel = "M1"\n\tmodfile = "\/m\/agot\/descriptor.mod"/,
  );
  // A fake ck3-tiger that prints JSON like the real one.
  let bin = fs.mkdtempSync(j(os.tmpdir(), "ms-tiger-"));
  let exe = j(bin, "ck3-tiger");
  fs.writeFileSync(
    exe,
    "#!/usr/bin/env node\nconst a=process.argv;const d=a.at(-1).replace(/descriptor.mod$/,'');" +
      "console.log('[\\n'+JSON.stringify({severity:'error',key:'encoding',message:'Expected UTF-8 BOM encoding',locations:[{path:'x.txt',fullpath:d+'x.txt'}]})+'\\n]');",
  );
  fs.chmodSync(exe, 0o755);
  let r = await tiger.run({ exe, game: null, patchDir: bin, mods: [] });
  assert.equal(r[0].ok, false);
  assert.match(r[0].detail, /encoding/);
  let missing = await tiger.run({
    exe: j(bin, "nope"),
    patchDir: bin,
    mods: [],
  });
  assert.equal(missing[0].skipped, true);
});

test("objects: plan never edits sources and reports every winner", async () => {
  let t = library({ 1: "Kingdom 1", 2: "Kingdom 2", 3: "Kingdom 3" });
  t.put(j(t.content, "1", "common/traits/k1.txt"), BRAVE);
  t.put(
    j(t.content, "2", "common/traits/k2.txt"),
    BRAVE.replace("index = 3", "index = 5"),
  );
  let before = fs.readFileSync(
    j(t.content, "1", "common/traits/k1.txt"),
    "utf8",
  );
  let s = await scan(t.g, t.db);
  let r = objects.plan(s, new Set(), (s2, i, file) => ({
    mod: s2.mods[i].id,
    name: s2.mods[i].name,
    i,
    file,
    h: "x",
  }));
  assert.equal(
    r.rows.find((x) => x.key === "brave").winner,
    "Kingdom 2 (common/traits/k2.txt)",
  );
  assert.equal(
    fs.readFileSync(j(t.content, "1", "common/traits/k1.txt"), "utf8"),
    before,
  );
});
