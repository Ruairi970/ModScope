// Authored Stage 1A contracts. No game code. Targets and outcomes are specified independently of the planner.
const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  T = require("../ui/trials"),
  R = require("../ui/roots"),
  old = require("../ui/lab");
let rows = [],
  runs = [],
  retained = 0,
  total = 0,
  links = 0,
  bad = 0,
  roots = 0,
  invalid = 0,
  redundant = 0,
  nTrials = 0,
  correct = 0,
  definitive = 0;
function test(title, f) {
  f();
  rows.push(title);
  console.log("PASS", title);
}
function fixture(n) {
  return {
    mods: Array.from({ length: n }, (_, i) => ({
      name: "Mod " + i,
      id: String(i),
      alias: [String(i)],
      enabled: true,
      pos: i + 1,
      path: "mod/" + i,
      needs: [],
      dependants: [],
    })),
    configs: [{ file: "activation", digest: "A" }],
    order: { invalid: [], edges: [] },
    findings: [],
  };
}
function add(s, category, title, ids, severity = "High") {
  let id = String(s.findings.length);
  s.findings.push({
    category,
    title,
    ids,
    severity,
    id,
    key: id,
    rule: category,
    strength: "Confirmed",
    action: "Review",
    details: [],
  });
}
function group(s, expected, ctx = {}) {
  let r = R.analyze(s, ctx);
  const got = new Set(r.groups.flatMap((g) => [...g.findings, ...g.related]));
  retained += got.size;
  total += s.findings.length;
  assert.equal(got.size, s.findings.length);
  const actual = r.groups.filter((g) => g.id.startsWith("requirement:"));
  assert.deepEqual(
    actual.map((g) => g.id.slice(12)).sort(),
    Object.keys(expected).sort(),
  );
  for (let g of actual) {
    roots++;
    const indices = expected[g.id.slice(12)];
    for (let i of g.related) {
      links++;
      if (!indices.includes(i)) bad++;
    }
    assert.deepEqual(g.related, indices);
  }
  return r;
}
function cascade(n) {
  let s = fixture(16);
  for (let i = 0; i < n; i++)
    add(s, "Dependency", "Missing or external requirement: Core" + i, [0]);
  for (let i = 1; i < 15; i++) {
    s.mods[0].dependants.push(i);
    s.mods[i].needs = [0];
    add(s, "References", "Invalid reference #" + i, [i]);
  }
  add(s, "References", "Independent error", [15]);
  add(s, "References", "Critical unresolved", [0], "Critical");
  return s;
}
const range = (start, n) => Array.from({ length: n }, (_, i) => start + i);
test("Framework and indirect dependants, independent and critical controls", () =>
  group(cascade(1), { core0: range(1, 14) }));
test("Two plausible explanations for shared references", () =>
  group(cascade(2), { core0: range(2, 14), core1: range(2, 14) }));
test("Documented patch and two disappearing conflicts", () => {
  const s = fixture(3);
  s.mods[0].patches = ["2"];
  s.mods[2].needs = [0, 1];
  const prev = structuredClone(s);
  prev.mods[2].enabled = false;
  for (let k of ["X", "Y"]) add(prev, "Definitions", k, [0, 1]);
  const before = group(prev, {});
  assert.match(
    before.groups.find((x) => x.id.startsWith("patch")).title,
    /Disabled/,
  );
  const r = group(s, {}, { previous: { ...prev, ...before } });
  assert.equal(r.delta.gone.length, 2);
  assert.match(r.groups[0].title, /Active/);
});
test("Patch before parent blocks tests", () => {
  const s = fixture(3);
  s.mods[0].needs = [1, 2];
  s.order.edges = [{ from: 1, to: 0, mandatory: true }];
  add(s, "Order", "Parent should precede patch", [1, 0]);
  assert.equal(
    group(s, {}).groups[0].classification,
    "Confirmed configuration problem",
  );
  assert.throws(() => T.create(s), /mandatory/);
});
function execute(
  n,
  focus,
  oracle,
  strategy = "Auto",
  base = [],
  configure = () => {},
) {
  let s = fixture(n);
  configure(s);
  let t = T.create(s, base, focus, strategy),
    seen = new Set(),
    changes = 0,
    attempts = 0;
  while (true) {
    const p = T.plan(t);
    if (!p.ids) return { t, p, changes, attempts, s };
    assert.ok(attempts++ < 150);
    let ids = p.ids,
      token = ids.join();
    if (
      t.base.some((i) => !ids.includes(i)) ||
      ids.some((i) => t.needs[i].some((j) => !ids.includes(j)))
    )
      invalid++;
    if (
      seen.has(token) &&
      strategy !== "Repeat" &&
      !p.reason.startsWith("Confirmation")
    )
      redundant++;
    nTrials++;
    seen.add(token);
    const d = T.diff(t, t.last, ids);
    changes += d.on.length + d.off.length + d.move.length;
    t.verification = "Manually confirmed";
    T.record(t, oracle(ids) ? "Fail" : "Pass");
    t = JSON.parse(JSON.stringify(t));
  }
}
function confirm(x, expected) {
  definitive++;
  assert.deepEqual(x.p.confirmed, expected);
  correct++;
}
function compare(n, target, focus) {
  const fails = (ids) => ids.includes(target);
  const x = execute(n, focus, fails);
  confirm(x, [[target]]);
  // Same original, baseline, confirmation policy and oracle. Binary uses conventional halves.
  let b = execute(n, [], fails, "Binary");
  assert.deepEqual(b.p.confirmed, [[target]]);
  // Also record the previous release's actual binary workflow without confirmation.
  let l = old.createLab(x.s, "Binary", "stage"),
    last = l.original,
    flips = 0;
  while (!l.done) {
    let d = T.diff(x.t, last, l.next);
    flips += d.on.length + d.off.length;
    last = l.next;
    old.answer(l, fails(last) ? "Fail" : "Pass", "");
  }
  assert.deepEqual(l.current, [target]);
  runs.push([
    n,
    target,
    focus.join(", ") || "none",
    x.attempts,
    x.changes,
    b.attempts,
    b.changes,
    l.history.length,
    flips,
  ]);
}
test("One culprit among 100 with direct, noisy, absent and misleading evidence", () => {
  compare(100, 72, [72]);
  compare(100, 72, [71, 72, 73]);
  compare(100, 72, []);
  compare(100, 72, [10]);
});
test("A and B fail together and pass independently", () =>
  confirm(
    execute(8, [2, 6], (a) => a.includes(2) && a.includes(6)),
    [[2, 6]],
  ));
test("Passing superset with mitigating C", () => {
  const x = execute(
    3,
    [0, 1],
    (a) => a.includes(0) && a.includes(1) && !a.includes(2),
    "Pairs",
  );
  confirm(x, [[0, 1]]);
  assert.match(x.p.reason, /larger set passed/);
});
test("Independent failures", () =>
  confirm(
    execute(10, [], (a) => a.includes(1) || a.includes(7), "Multiple"),
    [[1], [7]],
  ));
test("Essential conversion transitively preserves core", () => {
  let x = execute(
    12,
    [7],
    (a) => a.includes(7),
    "Auto",
    [1],
    (s) => {
      s.mods[1].needs = [0];
      s.mods[7].needs = [1];
    },
  );
  assert.ok(x.t.history.every((a) => a.ids.includes(0) && a.ids.includes(1)));
  confirm(x, [[7]]);
});
test("Wrong order, unexpected activation and unverified answers", () => {
  let s = fixture(3);
  assert.equal(T.verify(s, s, [0, 2, 1]).status, "Mismatch");
  assert.equal(T.verify(s, s, [0, 1]).status, "Mismatch");
  assert.throws(() => T.record(T.create(s), "Fail"), /Confirm/);
});
test("Correction invalidates subsequent conclusion", () => {
  let x = execute(4, [2], (a) => a.includes(2));
  T.revise(x.t, 0, "Pass");
  assert.equal(T.plan(x.t).outcome, "Unable to reproduce");
  assert.equal(x.t.audit[0].removed.length, x.attempts);
});
test("Interrupted trial and resume after serialization", () => {
  const t = T.create(fixture(50));
  t.verification = "Manually confirmed";
  T.record(t, "Fail");
  assert.deepEqual(T.plan(JSON.parse(JSON.stringify(t))), T.plan(t));
});
test("Workshop receipt update invalidates verification", () => {
  const s = fixture(3),
    next = structuredClone(s);
  next.mods[1].updated = 12345;
  assert.equal(T.verify(s, next, [0, 1, 2]).status, "Invalidated");
});
function noisy(count) {
  const s = cascade(1),
    diag = {
      groups: [
        {
          category: "Warning",
          key: "logging core",
          matches: [{ i: 15, term: "logger", role: "stack" }],
          count,
        },
      ],
    };
  const r = group(s, { core0: range(1, 14) }, { diag });
  assert.equal(
    r.groups.find((a) => a.id.startsWith("log:")).classification,
    "Weak association",
  );
  assert.equal(
    r.groups.find((a) => a.id === "requirement:core0").logs.length,
    0,
  );
  return r.groups.map((a) => a.id);
}
test("Misleading reporting framework stays weak", () => noisy(1));
test("Repeated warning cannot promote an association", () =>
  assert.deepEqual(noisy(6000), noisy(1)));
test("Intermittent contradiction stays inconclusive", () => {
  let i = 0,
    x = execute(5, [], () => ++i % 2, "Repeat");
  assert.equal(x.attempts, 5);
  assert.equal(x.p.outcome, "Inconclusive");
});
test("500 mods with and without relevant evidence", () => {
  compare(500, 476, [476]);
  compare(500, 476, []);
});
test("References remaining after requirement disappears weaken hypothesis", () => {
  let prev = cascade(1),
    s = structuredClone(prev);
  s.findings.shift();
  let r = group(s, {}, { previous: { ...prev, ...R.analyze(prev) } });
  assert.ok(r.groups.some((a) => a.against.length));
  assert.match(r.delta.recheck[0], /14 remain/);
});
test("Unable to reproduce", () =>
  assert.equal(execute(8, [], () => false).p.outcome, "Unable to reproduce"));
test("Intentional overrides stay inspectable", () => {
  let s = fixture(500);
  for (let i = 1; i < 500; i++)
    add(s, "Files", "Identical bytes", [0, i], "Informational");
  assert.ok(group(s, {}).groups.every((a) => a.info));
});
assert.equal(invalid + redundant + bad, 0);
const sum = (i) => runs.reduce((n, r) => n + r[i], 0);
const report = `# Stage 1A • measured synthetic checks

Generated by npm run stage. All ${rows.length} scenario groups passed. Inputs are authored scan objects and deterministic simulated observations, including a deliberately intermittent sequence. The separate Electron workflow uses filesystem fixtures. No real gameplay validation.

- Matching requirement roots ${roots}/${roots} across the framework checks, including repeated log controls. Incorrect downstream links ${bad}/${links} (${(100 * bad) / links}%). Links measure plausible associations specified in the fixtures. They cannot measure actual causation.
- Underlying finding indices retained ${retained}/${total} (${(100 * retained) / total}%). This measures reachability in the grouped model, without clicking every UI detail.
- Exact expected suspect groups ${correct}/${definitive} scored reductions. Incorrect definitive outcomes ${definitive - correct} on this set. Intermittent and unreproduced controls separately asserted.
- Invalid dependency or essential configurations ${invalid}/${nTrials}. Unplanned duplicate trials ${redundant}/${nTrials}. Deliberate confirmation, correction and repetition are outside the duplicate definition. These denominators include both Auto and comparison runs through the new engine.
- Serialization recovery 1/1 dedicated interruption case. Each automated planner step also crossed a JSON round trip.

## Single failure comparison

Each row starts fully enabled. Count one switch per changed mod and one trial per recorded outcome, including baseline and intentional confirmation. The prior Binary implementation starts with a clean baseline, then full list, and stops without confirmation. Controlled Binary uses the new verification schedule and halves. All three run the same deterministic failure predicate on each row. Focus IDs are supplied clues, sometimes deliberately missing or wrong. This measures switches, not human minutes or evidence retrieval accuracy.

| Mods | Culprit | Focus | Auto trials | Switches | Controlled binary trials | Switches | Prior binary trials | Switches |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
${runs.map((r) => "| " + r.join(" | ") + " |").join("\n")}
| Total | | | ${[3, 4, 5, 6, 7, 8].map(sum).join(" | ")} |

The difference depends on clue quality and baseline order. A wrong focus can add work. These deliberately chosen examples are not a population estimate. A passing superset is evidence of possible mitigation only. The patch example compares synthetic before and after findings with two disappearances. It does not execute a patch.

## Coverage

${rows.map((x, i) => i + 1 + ". " + x).join("\n")}
`;
if (process.argv.includes("--report"))
  fs.writeFileSync("docs/Stage-bench.md", report);
console.log(report.split("## Coverage")[0]);
