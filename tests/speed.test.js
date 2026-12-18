// Scan speed work must not change results. Parallel and inline scans of the
// same synthetic CK3 list are compared field by field, and the time-left
// estimator is checked against a fake clock.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const { join } = require("path"),
  fs = require("fs");
const fixture = require("./fixture"),
  { scan } = require("../core/scan"),
  { script } = require("../core/formats"),
  { estimator, left, units } = require("../core/estimate"),
  { definitions } = require("../core/ck3");

function build(f, n = 30) {
  const content = join(f.lib, "workshop/content/1158310"),
    enabled = [];
  for (let i = 100; i < 100 + n; i++) {
    const d = join(content, String(i));
    f.put(
      join(d, "descriptor.mod"),
      `name="Mod ${i}"\nremote_file_id="${i}"\n`,
    );
    enabled.push(`mod/ugc_${i}.mod`);
    for (let k = 0; k < 8; k++) {
      let body = "";
      for (let e = 0; e < 10; e++)
        body += `shared_${(i + e) % 25} = {\n\tdiplomacy = ${e % 3}\n\ticon = "gfx/x/${e}.dds"\n\tdesc = { trigger = { has_trait = brave } desc = "t_${e}" }\n}\n`;
      if (k === 7 && i % 9 === 0) body += "broken = {\n";
      f.put(join(d, "common/traits", k + ".txt"), body);
      f.put(
        join(d, "events", k + ".txt"),
        `namespace = m${i}\nm${i}.${k} = { trigger = { has_trait = shared_${k} } immediate = { trigger_event = m${i + 1}.${k} } }\n`,
      );
      f.put(
        join(d, "localization/english", `m${i}_${k}_l_english.yml`),
        `\uFEFFl_english:\n m${i}.${k}.t:0 "Title \\"${k}\\""\n`,
      );
      f.put(join(d, "gfx/interface", k + ".dds"), Buffer.alloc(900 + k, k));
      f.put(join(d, "x/settings.ini"), "[a]\nb=1\n");
    }
    if (i === 110) f.put(join(d, "x/bin.txt"), Buffer.from([1, 0, 2]));
  }
  f.put(
    join(f.user, "dlc_load.json"),
    JSON.stringify({ enabled_mods: enabled }),
  );
}
const strip = (r, root) =>
  JSON.parse(
    JSON.stringify(r, (k, v) =>
      ["elapsed", "time", "timing", "modified"].includes(k) ? undefined : v,
    ).replaceAll(root, "<root>"),
  );

test("parallel and inline scans give identical results", async () => {
  const f = fixture();
  build(f);
  const runs = [];
  for (const threads of ["0", "2"]) {
    process.env.MODSCOPE_SCAN_THREADS = threads;
    const db = join(f.root, "index-" + threads + ".db"),
      events = [];
    const first = await scan(f.g, db, true, (x) => events.push(x)),
      repeat = await scan(f.g, db, false);
    runs.push({ first: strip(first, f.root), repeat: strip(repeat, f.root) });
    const files = events.filter((x) => x.phase === "files");
    assert.ok(files.length, "file progress reported");
    assert.equal(files.at(-1).total, first.count);
    for (let k = 1; k < files.length; k++)
      assert.ok(files[k].percent >= files[k - 1].percent, "percent rises");
    assert.ok(events.some((x) => x.phase === "analysis" && x.eta >= 0));
    assert.equal(repeat.cached, repeat.count);
    assert.ok(first.timing.files >= 0 && first.timing.analysis >= 0);
  }
  delete process.env.MODSCOPE_SCAN_THREADS;
  assert.deepEqual(runs[1], runs[0]);
  assert.ok(runs[0].first.findings.length > 0);
  assert.ok(
    runs[0].first.errors.some((e) => e.includes("Unsupported encoding")),
  );
});

test("parser keeps quotes, lines and errors", () => {
  const tree = script('a = "x\\"y" # c { \nb = { c >= 2 "d" }\n"e"');
  assert.deepEqual(JSON.parse(JSON.stringify(tree)), [
    { k: "a", op: "=", v: 'x\\"y', line: 1 },
    {
      k: "b",
      op: "=",
      v: [
        { k: "c", op: ">=", v: "2", line: 2 },
        { k: "", op: "", v: "d", line: 2 },
      ],
      line: 2,
    },
    { k: "", op: "", v: "e", line: 3 },
  ]);
  assert.throws(() => script("a = {"), /Unclosed block/);
  assert.throws(() => script("a = }"), /Missing script value at 1/);
});

test("definition values ignore line numbers", () => {
  const a = definitions("common/traits/a.txt", "t = { x = 1 }"),
    b = definitions("common/traits/b.txt", "\n\nt = {\n x = 1\n}");
  assert.equal(a[0].val, b[0].val);
  assert.equal(a[0].sample, '[{"k":"x","op":"=","v":"1"}]');
});

test("estimate follows the live rate and uses history early", () => {
  let t = 0;
  const clock = () => t,
    e = estimator(1000, null, () => 0, clock);
  t = 100;
  assert.equal(e.update(10).eta, null, "too early without history");
  for (let done = 100; done <= 500; done += 100) {
    t = done * 10; // 10 ms per unit
    e.update(done);
  }
  const mid = e.update(500);
  assert.equal(mid.percent, 50);
  assert.ok(Math.abs(mid.eta - 5000) < 250, "eta " + mid.eta);
  const h = estimator(1000, 4, () => 300, ((t = 0), clock));
  t = 1;
  assert.ok(Math.abs(h.update(1).eta - (999 * 4 + 300)) < 50);
  assert.equal(left(null), "estimating time left");
  assert.equal(left(2000), "almost done");
  assert.equal(left(4000), "a few seconds left");
  assert.equal(left(41000), "about 40 s left");
  assert.equal(left(190000), "about 3 min left");
  assert.ok(units({ read: true, size: 1000 }) > units({ size: 1000 }, true));
});
