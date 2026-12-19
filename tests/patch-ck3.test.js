// Patch Builder, CK3 rules: compatch authority, on_action hooks, replace_path,
// and the optional duplicate-file output. Synthetic fixtures shaped like real
// CK3 mods (AGOT, LoV and their compatch); no game code runs here.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("fs"),
  os = require("os"),
  { join: j } = require("path");
const { scan } = require("../core/scan");
const patch = require("../core/patch");
const job = require("../core/patch/job");
const { supersede, initials } = require("../core/patch/compatch");
const { replaces, precedence } = require("../core/patch/ck3rules");
const onaction = require("../core/patch/onaction");
const { statements } = require("../core/patch/ck3");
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
// Three mods loading in the order 1, 2, 3, with the given names and extra
// descriptor lines.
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
const triggers = (prefix, n) =>
  Array.from(
    { length: n },
    (_, k) =>
      prefix + "_trigger_" + k + " = {\n\tis_alive = yes\n\tage > " + k + "\n}",
  ).join("\n");

test("compatch names and initials", () => {
  assert.equal(initials("A Game of Thrones (AGOT)"), "agot");
  assert.equal(initials("Legacy of Valyria"), "lov");
  let mods = [
    { name: "A Game of Thrones (AGOT)", pos: 1, needs: [] },
    { name: "Legacy of Valyria", pos: 2, needs: [] },
    { name: "LoV + AGOT Compatch", pos: 3, needs: [] },
    { name: "Unrelated Patch", pos: 4, needs: [] },
  ];
  let r = supersede(mods, [{ i: 0 }, { i: 1 }, { i: 2 }]);
  assert.deepEqual(
    r.keep.map((x) => x.i),
    [2],
  );
  assert.equal(r.dropped[0].by.strength, "Moderate");
  // A compatch for other mods supersedes nothing; an earlier mod never does.
  assert.equal(supersede(mods, [{ i: 0 }, { i: 3 }]).dropped.length, 0);
  assert.equal(
    supersede([{ ...mods[2], pos: 0 }, mods[0]], [{ i: 0 }, { i: 1 }]).dropped
      .length,
    0,
  );
});

test("CK3 rules: replace_path covers one folder, precedence is documented", () => {
  assert.ok(replaces(["common/traits"], "common/traits/00_traits.txt"));
  assert.ok(!replaces(["common"], "common/traits/00_traits.txt"));
  assert.ok(!replaces(["history"], "history/titles/k_x.txt"));
  assert.equal(
    precedence("localization/english/a_l_english.yml").rule,
    "First wins",
  );
  assert.equal(precedence("common/on_action/x.txt").rule, "Combined");
  assert.equal(precedence("common/traits/x.txt").rule, "Last wins");
});

test("a compatch that empties a file wins: no triggers come back", async () => {
  let t = library({
    1: "A Game of Thrones (AGOT)",
    2: "Legacy of Valyria",
    3: "LoV + AGOT Compatch",
  });
  let path = "common/scripted_triggers/lov_agot_triggers.txt";
  t.put(j(t.content, "1", path), triggers("agot", 10) + "\n");
  t.put(j(t.content, "2", path), triggers("lov", 10) + "\n");
  t.put(
    j(t.content, "3", path),
    "# Emptied on purpose: these triggers break with AGOT.\n",
  );
  let s = await scan(t.g, t.db);
  let plan = patch.plan(s, t.g);
  assert.ok(!plan.ops.some((x) => x.target === path), "no merge offered");
  let r = plan.report.find((x) => x.target === path);
  assert.equal(r.tier, "Resolved");
  assert.match(r.reason, /LoV \+ AGOT Compatch loads last/);
  assert.equal(r.superseded.length, 2);
});

test("a declared submod supersedes its parent; other mods still merge", async () => {
  let t = library(
    { 1: "Kingdom Overhaul", 2: "Better Traits", 3: "Overhaul Extra" },
    { 3: 'dependencies={ "Kingdom Overhaul" }\n' },
  );
  let path = "common/traits/00_traits.txt";
  t.put(
    j(t.dir, "game", path),
    "brave = {\n\tvalue = 1\n}\ncraven = {\n\tvalue = 1\n}\nshy = {\n\tvalue = 1\n}\n",
  );
  // The parent changes brave; the submod keeps that and removes craven.
  t.put(
    j(t.content, "1", path),
    "brave = {\n\tvalue = 2\n}\ncraven = {\n\tvalue = 1\n}\nshy = {\n\tvalue = 1\n}\n",
  );
  t.put(
    j(t.content, "2", path),
    "brave = {\n\tvalue = 1\n}\ncraven = {\n\tvalue = 1\n}\nshy = {\n\tvalue = 4\n}\n",
  );
  t.put(
    j(t.content, "3", path),
    "brave = {\n\tvalue = 2\n}\nshy = {\n\tvalue = 1\n}\n",
  );
  let s = await scan(t.g, t.db);
  let op = patch.plan(s, t.g).ops.find((x) => x.target === path);
  assert.deepEqual(
    op.superseded.map((x) => [x.name, x.strength]),
    [["Kingdom Overhaul", "Strong"]],
  );
  // Better Traits' shy change merges; the submod's removal of craven is a
  // choice between it and Better Traits, never silently undone.
  assert.equal(op.tier, "Assisted");
  assert.deepEqual(
    op.choices.map((c) => c.key),
    ["craven"],
  );
  assert.match(op.reason, /Left out, because a later mod already decided them/);
  let out = fs.mkdtempSync(j(os.tmpdir(), "ms-out-"));
  let r = await job.build(
    s,
    t.g,
    review({ ops: [op] }, out, {
      selected: [op.id],
      choices: { [op.id]: { craven: "3" } },
    }),
    t.db,
  );
  assert.ok(r.ok, JSON.stringify(r.checks, null, 1));
  let text = fs.readFileSync(j(r.dir, path), "utf8");
  assert.match(text, /brave = \{\n\tvalue = 2/);
  assert.match(text, /shy = \{\n\tvalue = 4/);
  assert.doesNotMatch(text, /craven/);
  assert.ok(
    r.checks.some(
      (c) => /^Coverage/.test(c.name) && c.ok && /superseded/.test(c.detail),
    ),
  );
  assert.ok(r.checks.some((c) => c.name === "Load-neutral" && c.ok));
});

const VANILLA_ON_ACTION =
  "on_yearly_pulse = {\n\ton_actions = {\n\t\tvanilla_pulse\n\t}\n}\n" +
  "random_yearly_pulse = {\n\ttrigger = { is_ai = no }\n\tevents = { v.1 }\n}\n";
test("on_action hooks two mods appended are combined like separate files", async () => {
  let t = library({
    1: "Valyrian Steel",
    2: "Dragon Hatching",
    3: "Kingdom 3",
  });
  let path = "common/on_action/yearly_on_actions.txt";
  t.put(j(t.dir, "game", path), VANILLA_ON_ACTION);
  t.put(
    j(t.content, "1", path),
    VANILLA_ON_ACTION.replace(
      "vanilla_pulse",
      "vanilla_pulse\n\t\tsteel_pulse",
    ),
  );
  t.put(
    j(t.content, "2", path),
    VANILLA_ON_ACTION.replace("vanilla_pulse", "vanilla_pulse dragon_pulse"),
  );
  let s = await scan(t.g, t.db);
  let op = patch.plan(s, t.g).ops.find((x) => x.target === path);
  assert.equal(op.tier, "Safe", op.reason);
  assert.match(op.reason, /Hooks that mods added/);
  let out = fs.mkdtempSync(j(os.tmpdir(), "ms-out-"));
  let r = await job.build(
    s,
    t.g,
    review({ ops: [op] }, out, { selected: [op.id] }),
    t.db,
  );
  assert.ok(r.ok, JSON.stringify(r.checks, null, 1));
  let text = fs.readFileSync(j(r.dir, path), "utf8");
  let block = statements(text).find((x) => x.key === "on_yearly_pulse");
  let hooks = onaction.shape(statements, {
    text: text.slice(block.start, block.end),
  }).lists.on_actions;
  assert.deepEqual(hooks, ["vanilla_pulse", "steel_pulse", "dragon_pulse"]);
  // The untouched on_action is copied once, not duplicated.
  assert.equal(text.match(/random_yearly_pulse/g).length, 1);
});

test("on_action blocks stay a choice when a trigger or a removal differs", () => {
  const v = (text) => ({ norm: statements(text)[0].norm, text });
  let base = v("p = {\n\ttrigger = { a = b }\n\ton_actions = { x }\n}");
  let changed = v("p = {\n\ttrigger = { a = c }\n\ton_actions = { x y }\n}");
  let added = v("p = {\n\ttrigger = { a = b }\n\ton_actions = { x z }\n}");
  let removed = v("p = {\n\ttrigger = { a = b }\n\ton_actions = { z }\n}");
  let delayed = v(
    "p = {\n\ttrigger = { a = b }\n\ton_actions = { x }\n\tevents = { delay = { days = 5 } e.1 }\n}",
  );
  const combine = (...rows) =>
    onaction.combine(
      statements,
      { base },
      rows.map((x, i) => ({ mod: String(i), v: x })),
    );
  assert.equal(combine(changed, added), null);
  assert.equal(combine(removed, added), null);
  assert.equal(combine(delayed, added), null);
  let ok = combine(
    added,
    v("p = {\n\ttrigger = { a = b }\n\ton_actions = { x w }\n}"),
  );
  assert.deepEqual(ok.lists.on_actions, ["x", "z", "w"]);
});

test("replace_path on a parent folder keeps the game's copy as the merge base", async () => {
  let t = library(
    { 1: "Kingdom 1", 2: "Kingdom 2", 3: "Total Conversion" },
    { 3: 'replace_path="common"\n' },
  );
  let path = "common/traits/00_traits.txt";
  t.put(
    j(t.dir, "game", path),
    "brave = { value = 1 }\ncraven = { value = 1 }\n",
  );
  t.put(
    j(t.content, "1", path),
    "brave = { value = 2 }\ncraven = { value = 1 }\n",
  );
  t.put(
    j(t.content, "2", path),
    "brave = { value = 1 }\ncraven = { value = 3 }\n",
  );
  let s = await scan(t.g, t.db);
  let op = patch.plan(s, t.g).ops.find((x) => x.target === path);
  assert.ok(op.base, "common/traits is not replaced by replace_path=common");
  assert.equal(op.tier, "Safe");
});

test("an exact duplicate file can be hidden, Assisted and checked", async () => {
  let t = library({ 1: "Kingdom 1", 2: "Kingdom 2", 3: "Kingdom 3" });
  let dup = "common/traits/zz_shared_traits.txt";
  let body = "shared_trait = {\n\tvalue = 1\n}\n";
  t.put(j(t.content, "1", dup), body);
  t.put(
    j(t.content, "2", "common/traits/kingdom2_traits.txt"),
    body + "own_trait = {\n\tvalue = 2\n}\n",
  );
  // A duplicated on_action is never hidden: both copies fire.
  t.put(
    j(t.content, "1", "common/on_action/k1.txt"),
    "on_x = { events = { a.1 } }\n",
  );
  t.put(
    j(t.content, "2", "common/on_action/k2.txt"),
    "on_x = { events = { a.1 } }\n",
  );
  let s = await scan(t.g, t.db);
  let plan = patch.plan(s, t.g);
  let hides = plan.ops.filter((x) => x.kind === "ck3.hide");
  assert.deepEqual(
    hides.map((x) => x.target),
    ["hide/" + dup],
  );
  let op = hides[0];
  assert.equal(op.tier, "Assisted");
  assert.deepEqual(op.hide.survivors, ["common/traits/kingdom2_traits.txt"]);
  let out = fs.mkdtempSync(j(os.tmpdir(), "ms-out-"));
  let r = await job.build(
    s,
    t.g,
    review(plan, out, { selected: [op.id] }),
    t.db,
  );
  assert.ok(r.ok, JSON.stringify(r.checks, null, 1));
  assert.ok(r.checks.some((c) => /^Still defined/.test(c.name) && c.ok));
  // The rescan with the patch loaded last ran and found nothing serious.
  assert.ok(r.checks.some((c) => c.name === "No new serious findings" && c.ok));
  assert.ok(r.checks.some((c) => c.name === "Patch wins its files" && c.ok));
  assert.ok(r.checks.some((c) => c.name === "Load-neutral" && c.ok));
  let text = fs.readFileSync(j(r.dir, dup), "utf8");
  // UTF-8 with a BOM, comments only.
  assert.ok(text.startsWith("\uFEFF"));
  assert.ok(
    text
      .slice(1)
      .split("\n")
      .every((l) => !l || l.startsWith("#")),
  );
  // If the surviving copy changes, the check catches it.
  t.put(
    j(t.content, "2", "common/traits/kingdom2_traits.txt"),
    "shared_trait = {\n\tvalue = 9\n}\n",
  );
  const { stillDefined } = require("../core/patch/loadtime");
  assert.deepEqual(stillDefined(s, op), ["shared_trait"]);
});
