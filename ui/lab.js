function closure(l, ids) {
  let set = new Set([...(l.base || []), ...ids]);
  for (let i of set) for (let x of l.needs[i]) set.add(x);
  return l.original.filter((i) => set.has(i));
}
function investigationKey(s) {
  return JSON.stringify([
    s.version,
    s.build,
    s.configs,
    s.mods.map((m) => [m.enabled, m.pos, m.needs]),
  ]);
}
function createLab(s, mode, objective, base, rank = [], essential = []) {
  let original = s.mods.flatMap((m, i) => (m.enabled ? [i] : []));
  if (!original.length)
    throw Error("Confirm enabled mods in Load Order first.");
  if (
    original.some(
      (i) =>
        s.order.invalid.includes(i) ||
        s.mods[i].needs.some((x) => !original.includes(x)),
    )
  )
    throw Error("Resolve missing, ambiguous or disabled dependencies first.");
  let l = {
    mode,
    stateKey: investigationKey(s),
    objective,
    original,
    paths: s.mods.map((m) => m.path),
    names: s.mods.map((m) => m.name),
    fingerprints: s.mods.map((m) => m.digest),
    needs: s.mods.map((m) => m.needs),
    current: original,
    queue: [],
    history: [],
    n: 2,
  };
  l.base = closure(
    l,
    essential.filter((x) => original.includes(x)),
  );
  if (l.base.length === original.length && mode !== "Repeat")
    throw Error(
      "Every enabled mod is essential. Choose Repeat or keep at least one candidate available.",
    );
  if (mode === "Regression") {
    if (!base) throw Error("Mark a profile working first.");
    let changed = original.filter(
      (i) =>
        !base.mods.some(
          (x) =>
            x.path === s.mods[i].path &&
            x.digest === s.mods[i].digest &&
            x.pos === s.mods[i].pos,
        ),
    );
    l.queue = [
      closure(
        l,
        original.filter((x) => !changed.includes(x)),
      ),
      closure(l, changed),
    ];
  }
  if (mode === "Pairs") {
    let pairs = new Map();
    function add(a, b, w) {
      if (a === b || !original.includes(a) || !original.includes(b)) return;
      let key = [a, b].sort((x, y) => x - y).join(",");
      pairs.set(key, (pairs.get(key) || 0) + w);
    }
    for (let f of s.findings.slice(0, 2000))
      for (let i of f.ids.slice(1, 12)) add(f.ids[0], i, 4);
    for (let i of rank.slice(0, 5)) for (let x of original) add(i, x, 2);
    for (let [i, x] of original.entries())
      add(x, original[(i + 1) % original.length], 1);
    l.queue = [...pairs]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 40)
      .map(([k]) => closure(l, k.split(",").map(Number)));
  }
  l.next = mode === "Repeat" ? original : l.base;
  l.reason =
    mode === "Repeat"
      ? "Repeat the original configuration five times."
      : l.base.length
        ? "Reproduce with essential mods and their prerequisites only."
        : "Check whether the same failure occurs without mods.";
  return l;
}
function answer(l, result, note) {
  l.history.push({
    ids: l.next,
    result,
    note,
    time: Date.now(),
    reason: l.reason,
  });
  if (!["Pass", "Fail"].includes(result)) {
    l.paused = true;
    return;
  }
  if (l.mode === "Repeat") {
    if (
      l.history.filter((x) => ["Pass", "Fail"].includes(x.result)).length >= 5
    )
      l.done =
        new Set(
          l.history
            .filter((h) => ["Pass", "Fail"].includes(h.result))
            .map((h) => h.result),
        ).size > 1
          ? "Inconsistent outcomes. Repeat suspect and control trials under the same conditions."
          : "Five consistent trials recorded. Other scenarios may still fail.";
    return;
  }
  if (l.next.join(",") === (l.base || []).join(",")) {
    if (result === "Fail") {
      l.done = l.base?.length
        ? "Baseline also failed. Check the essential set, game, DLC and settings."
        : "Baseline also failed. Investigate the game, DLC and settings first.";
      return;
    }
    l.next = l.original;
    l.reason = "Verify that the original set reproduces the same problem.";
    return;
  }

  let key = (a) => a.join(","),
    same = key(l.next) === key(l.original);
  if (same && (result === "Pass" || l.mode === "Baseline")) {
    l.done =
      result === "Pass"
        ? "Failure not reproduced. Try Repeat."
        : "Reproduced only with mods in these trials.";
    return;
  }
  let seen = new Set(
    l.history
      .filter((h) => ["Pass", "Fail"].includes(h.result))
      .map((h) => key(h.ids)),
  );
  if (["Pairs", "Regression"].includes(l.mode)) {
    while (l.queue.length) {
      let a = l.queue.shift();
      if (!seen.has(key(a))) {
        l.next = a;
        l.reason =
          l.mode === "Pairs"
            ? "Test a prioritized pair and its requirements."
            : "Separate changed from unchanged installed mods.";
        return;
      }
    }
    l.done =
      "Review failed trials. Removed files and older versions are not restored.";
    return;
  }
  if (result === "Fail") {
    l.current = l.next;
    l.n = 2;
    l.queue = [];
  }
  while (true) {
    while (l.queue.length) {
      let a = l.queue.shift();
      if (!seen.has(key(a))) {
        l.next = a;
        l.reason =
          "Try a smaller dependency-complete subset. Reproduce the same symptom.";
        return;
      }
    }
    let a = l.current.filter((i) => !l.base?.includes(i)),
      n = Math.min(l.n, a.length);
    if (a.length <= 1 || l.n > a.length) {
      l.done =
        l.mode === "Binary" && a.length > 1
          ? "Neither tested half isolated the symptom. Try Delta for interactions between groups."
          : "Smallest failing set observed on this path. Repeat it and a passing control. Other combinations may also fail.";
      return;
    }
    let parts = Array.from({ length: n }, (_, i) =>
      a.slice(
        Math.floor((i * a.length) / n),
        Math.floor(((i + 1) * a.length) / n),
      ),
    );
    l.queue = [
      ...parts,
      ...(l.mode === "Delta"
        ? parts.map((part) => a.filter((x) => !part.includes(x)))
        : []),
    ].map((ids) => closure(l, ids));
    l.n =
      l.mode === "Binary" || n === a.length
        ? a.length + 1
        : Math.min(n * 2, a.length);
  }
}
function snapshot(s) {
  return {
    time: s.time,
    build: s.build,
    version: s.version,
    configs: s.configs,
    issues: issueList(s),
    mods: s.mods.map(
      ({
        name,
        id,
        path,
        version,
        workshop,
        digest,
        enabled,
        pos,
        requires,
        modified,
        updated,
        missing,
        status,
        sample,
      }) => ({
        name,
        id,
        path,
        version,
        workshop,
        digest,
        enabled,
        pos,
        requires,
        modified,
        updated,
        missing,
        status,
        // Keep a bounded path-hash sample for explaining changes, no file contents.
        sample: Object.fromEntries(Object.entries(sample || {}).slice(0, 30)),
      }),
    ),
  };
}
function issueList(s) {
  return (
    s.issues ||
    s.findings
      ?.filter((x) => x.severity !== "Informational")
      .map(({ key, id, title, severity }) => ({
        key: key || id,
        title,
        severity,
      })) ||
    []
  );
}
function returned(s, history) {
  if (!history?.length) return [];
  let past = history[0].time === s.time ? history.slice(1) : history;
  if (!past[0]?.issues) return [];
  let previous = new Set(issueList(past[0]).map((f) => f.key)),
    older = new Set(
      past.slice(1).flatMap((h) => issueList(h).map((f) => f.key)),
    );
  return issueList(s)
    .filter((f) => !previous.has(f.key) && older.has(f.key))
    .map((f) => f.title);
}
// Human wording for values in change lists ("off → on" rather than "? → true").
function shown(key, v) {
  if (key === "enabled") return v == null ? "unknown" : v ? "on" : "off";
  return v == null ? "none" : v;
}
function changes(a, b) {
  if (!a || !b) return [];
  let out = [],
    oldPaths = new Map(a.mods.map((x) => [x.path, x])),
    now = new Set(b.mods.map((x) => x.path));
  for (let key of ["version", "build", "configs"])
    if (JSON.stringify(a[key]) !== JSON.stringify(b[key]))
      out.push("Changed " + key);
  for (let x of a.mods) if (!now.has(x.path)) out.push("Removed " + x.name);
  for (let x of b.mods) {
    let old = oldPaths.get(x.path);
    if (!old) {
      out.push("Added " + x.name);
      continue;
    }
    if (old.missing !== undefined && x.missing !== old.missing)
      out.push((x.missing ? "Missing " : "Available again ") + x.name);
    for (let key of [
      "digest",
      "pos",
      "enabled",
      "requires",
      "version",
      "updated",
    ]) {
      if (JSON.stringify(x[key]) === JSON.stringify(old[key])) continue;
      let description =
        {
          digest: "files",
          pos: "position",
          updated: "Workshop timestamp",
          requires: "requirements",
        }[key] || key;
      let detail = "";
      if (key === "digest" && old.sample && x.sample) {
        let paths = [
          ...new Set([
            ...Object.keys(old.sample),
            ...Object.keys(x.sample).slice(0, 30),
          ]),
        ];
        let changed = paths
          .filter((k) => old.sample[k] !== x.sample[k])
          .slice(0, 4);
        if (changed.length) detail = " · sampled paths " + changed.join(", ");
      } else if (["pos", "version", "enabled"].includes(key))
        detail = " · " + shown(key, old[key]) + " → " + shown(key, x[key]);
      out.push("Changed " + description + " • " + x.name + detail);
    }
  }
  if (a.issues && (b.issues || b.findings)) {
    const before = new Map(issueList(a).map((x) => [x.key, x.title])),
      after = new Map(issueList(b).map((x) => [x.key, x.title]));
    for (let [k, title] of after)
      if (!before.has(k)) out.push("New finding • " + title);
    for (let [k, title] of before)
      if (!after.has(k)) out.push("No longer observed • " + title);
  }
  return out;
}
const severities = { Critical: 0, High: 1, Moderate: 2, Medium: 2, Low: 3 },
  strengths = { Confirmed: 0, Strong: 0, Moderate: 1, Weak: 2, Unknown: 3 };
const weight = (f) =>
  (severities[f.severity] ?? 4) * 4 + (strengths[f.strength] ?? 3);
function troubleshoot(s, diag, known, symptom = "") {
  const options = [
    [
      /save|load|campaign/i,
      /save|trait|character|class|persist|script|culture|master|history|world/i,
      "Protect the original save. Compare a copied save with a fresh game in the same playset.",
    ],
    [
      /startup|boot|start|infinite|menu/i,
      /dependency|loader|order|syntax|class|dll/i,
      "Compare startup with the minimum required frameworks and check the first loading failure.",
    ],
    [
      /map|black|texture|graphics|interface|portrait|shader/i,
      /gfx|gui|map|texture|shader|dds|png|animation|portrait|interface/i,
      "Check the winning loose asset and repeat with only the relevant visual providers.",
    ],
    [
      /date|event|death|character|trigger/i,
      /event|script|trigger|character|activity|title|trait|scope/i,
      "Reproduce the same date or event on a copied campaign and compare log identifiers.",
    ],
    [
      /skill|item|ability|weapon|loot|faction|soldier/i,
      /ability|weapon|class|item|template|loot|reward|faction|def/i,
      "Inspect competing definitions and compare with an otherwise identical new game.",
    ],
    [
      /slow|performance|frame|stutter/i,
      /script|loop|memory|texture|allocation/i,
      "Repeat the same scene and compare frame times with a reduced set.",
    ],
  ];
  const [, pattern, advice] = options.find(([re]) => re.test(symptom)) || [
    null,
    null,
    "Repeat the same steps in a separate launcher playset and record the result.",
  ];
  let old = new Map((known?.mods || []).map((x) => [x.path, x])),
    rows = [],
    findings = s.mods.map(() => []);
  for (let f of s.findings) for (let i of f.ids) findings[i].push(f);
  for (let [i, m] of s.mods.entries()) {
    if (!m.enabled) continue;
    let relevant = findings[i]
        .filter((f) => f.severity !== "Informational")
        .sort((a, b) => weight(a) - weight(b)),
      log = diag?.rank?.find((x) => x.i === i || x.name === m.name),
      prev = old.get(m.path);
    let match =
      pattern &&
      relevant.find((f) => pattern.test(f.title + " " + (f.file || "")));
    // Prefer the most serious finding that fits the symptom, then the most serious overall.
    let first = match || relevant[0];
    // A log message whose suggested fix names this mod outranks generic finding advice.
    let fix = (diag?.groups || [])
      .filter((x) => x.fix?.targets?.includes(i))
      .sort(
        (a, b) =>
          (strengths[a.fix.strength] ?? 3) - (strengths[b.fix.strength] ?? 3) ||
          (severities[a.severity] ?? 4) - (severities[b.severity] ?? 4) ||
          b.count - a.count,
      )[0];
    let changed =
      known &&
      (!prev ||
        !prev.enabled ||
        m.digest !== prev.digest ||
        m.pos !== prev.pos ||
        m.version !== prev.version);
    if (!first && !log && !changed && !fix) continue;
    let reasons = [];
    if (first) reasons.push(first.title + " (" + first.strength + ")");
    if (fix)
      reasons.push(
        "Log: " +
          fix.key.slice(0, 160) +
          (fix.count > 1 ? " (" + fix.count + "×)" : ""),
      );
    if (log)
      reasons.push(
        "Imported log association: " +
          log.tokens.slice(0, 4).join(", ") +
          ". A reporter may be a victim.",
      );
    if (match && match !== relevant[0])
      reasons.push(
        "Symptom overlaps " + (match.file || match.title) + " • check manually",
      );
    if (changed)
      reasons.push(
        prev
          ? "Files, activation, order or version changed since the working scan."
          : "Added since the working scan.",
      );
    rows.push({
      name: m.name,
      reasons,
      action:
        (fix && (!first || fix.fix.strength === "Strong" || !match)
          ? fix.action
          : first?.action) || advice,
      priority: [
        Number(first?.severity === "High" || first?.severity === "Critical"),
        Number(fix?.fix.strength === "Strong"),
        Number(!!log && !!match),
        Number(!!log),
        Number(!!changed),
        Number(!!match),
      ],
    });
  }
  rows.sort((a, b) => {
    for (let k in a.priority)
      if (a.priority[k] !== b.priority[k]) return b.priority[k] - a.priority[k];
    return 0;
  });
  let context = changes(known, s).filter((x) =>
    /^(Removed|Missing|Changed (configs|build|version))/.test(x),
  );
  if (context.length)
    rows.unshift({
      name: "Configuration changes",
      reasons: context.slice(0, 6),
      action: advice,
    });
  if (!rows.length)
    rows.push({
      name: "Cause unknown",
      reasons: [
        "No matching active provider or recent change was established.",
      ],
      action: advice,
    });
  return rows.slice(0, 12);
}
if (typeof module !== "undefined")
  module.exports = {
    investigationKey,
    answer,
    createLab,
    snapshot,
    changes,
    returned,
    troubleshoot,
  };
