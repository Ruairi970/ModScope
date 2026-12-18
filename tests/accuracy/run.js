// Compare externally declared fixture outcomes with ModScope's public scan and diagnose APIs.
// Never write fixtures into a user's game installation.
const fs = require("node:fs"),
  os = require("node:os"),
  p = require("node:path");
const { games, cases, holdout } = require("./cases");
const root = p.resolve(process.env.MODSCOPE_ROOT || p.join(__dirname, "../.."));
const { scan } = require(p.join(root, "core/scan")),
  { diagnose } = require(p.join(root, "core/diagnostics"));
const report =
  process.env.MODSCOPE_REPORT || p.join(__dirname, "../../ACCURACY_REPORT.md");
const put = (f, content) => {
  fs.mkdirSync(p.dirname(f), { recursive: true });
  fs.writeFileSync(f, content);
};
const high = (x) => /^(Confirmed|Strong|High( Confidence)?)$/i.test(x.strength);
const actionLevels = ["Critical", "High", "Moderate", "Medium", "Low"];
const percent = (n, d) => (d ? ((n / d) * 100).toFixed(1) + "%" : "—");
async function scenario(t, folder) {
  let dir = p.join(folder, "game"),
    user = p.join(folder, "user"),
    id = games[t.game],
    plugin = ["Fallout4", "Skyrim"].includes(t.game);
  // Pass only fixture-owned paths, including the activation file, even if a Steam library exists.
  let mods = p.join(folder, "added"),
    path = (k) => (plugin ? p.join(dir, "Data", k) : p.join(mods, k));
  for (let f of [dir, user, mods]) fs.mkdirSync(f, { recursive: true });
  for (let [k, data] of Object.entries(t.mods)) {
    if (plugin) put(path(k), data);
    else
      for (let [file, v] of Object.entries(data)) put(p.join(path(k), file), v);
  }
  for (let [file, v] of Object.entries(t.base || {}))
    put(p.join(dir, "game", file), v);
  let enabled = t.active || Object.keys(t.mods);
  let g = {
    id,
    dir,
    user,
    config: p.join(user, "unused.cfg"),
    version: t.version,
    name: t.game,
    wotc: t.wotc ?? t.game === "WOTC",
    extra: plugin ? [] : [mods],
    order: enabled.map(path),
    rules: (t.rules || []).map(([mod, type, other, otherRange]) => ({
      game: id,
      mod,
      type,
      other,
      otherRange,
    })),
  };
  let s = await scan(g, p.join(folder, "hash.sqlite"), true);
  let key = (i) => (s.mods[i] ? p.basename(s.mods[i].path) : "?");
  let wrong = Object.keys(t.mods).filter((k) => {
    let x = s.mods.find((m) => m.path === path(k));
    return !x || x.enabled !== enabled.includes(k);
  });
  if (wrong.length)
    throw Error("Activation or inventory mismatch " + wrong.join(" "));
  if (t.log) {
    let file = p.join(folder, "error.log");
    put(file, t.log);
    let d = await diagnose([file], s);
    if (d.errors.length || !d.lines) throw Error("Log unavailable");
    let actual = d.rank.map((x) => ({
      label: "association " + key(x.i),
      kind: "association",
      ids: [key(x.i)],
      strength: x.strength,
    }));
    if (t.repeats && (d.groups.length !== 1 || d.groups[0].count !== t.repeats))
      actual.push({ label: "incorrect grouping", ids: [] });
    if (t.noGroups && d.groups.length)
      actual.push({ label: "normal line classified as error", ids: [] });
    return actual;
  }
  let findings = s.findings
    .filter((f) => actionLevels.includes(f.severity))
    .map((f) => ({
      label: f.category + " " + f.title + " " + (f.file || ""),
      category: f.category,
      level: f.severity,
      ids: [...new Set(f.ids.map(key))],
      action: f.action,
      strength: f.strength,
    }));
  for (let error of s.errors) {
    let msg = String(error),
      ids = Object.keys(t.mods).filter((k) => msg.includes(path(k)));
    // Do not double count parser coverage warnings that mirror a structured finding.
    if (
      findings.some(
        (x) =>
          /syntax|corrupt|invalid|pars|malform|truncat|unreadable/i.test(
            x.label,
          ) && ids.some((id) => x.ids.includes(id)),
      )
    )
      continue;
    findings.push({ label: msg, category: "Parse", ids, level: "Low" });
  }
  return findings.map((x) => ({
    ...x,
    label: x.label.replaceAll(folder, "<fixture>").trim(),
  }));
}
const groups = {
  absent:
    /depend|never|missing|expansion|dlc|version|target|require|install|incompat/i,
  disabled: /depend|missing|disabl/i,
  order: /order|precede/i,
  cycle: /order|cycle|circular|cyclic/i,
  duplicate: /duplicat|shared id/i,
  incompatible: /incompat/i,
  collision:
    /defin|shared|patch|class|config|collis|array|conflict|override|event|script|record|key|competi/i,
  reference: /refer|unresolved|missing|suppress|replac/i,
  version: /version|support/i,
  parse:
    /parse|syntax|metadata|integrity|invalid|empty|corrupt|truncat|archive|zero|unreadable|malformed/i,
};
function score(t, actual) {
  let extra = [...actual],
    hits = [],
    misses = [];
  for (let e of t.expected) {
    let x = extra.find((a) =>
      e.kind === "association"
        ? a.kind === "association" && a.ids.includes(e.ids[0])
        : groups[e.kind].test(a.category + " " + a.label) &&
          e.match.test(a.label) &&
          a.ids.some((i) => e.ids.includes(i)),
    );
    if (x) {
      extra.splice(extra.indexOf(x), 1);
      hits.push({
        e,
        x,
        actors:
          e.ids.slice().sort().join(",") === x.ids.slice().sort().join(","),
        severity:
          x.level === e.level ||
          (x.level === "Medium" && e.level === "Moderate"),
        fix: e.fix?.test(x.action || ""),
      });
    } else misses.push(e);
  }
  return { t, actual, hits, misses, extra };
}
function stats(rows) {
  let known = rows.filter((r) => !r.unknown),
    tp = known.flatMap((r) => r.hits),
    fp = known.flatMap((r) => r.extra),
    fn = known.flatMap((r) => r.misses);
  let positive = known.filter((r) => r.t.expected.length),
    negative = known.filter((r) => !r.t.expected.length);
  let cp = positive.filter((r) => r.hits.length).length,
    cn = negative.filter((r) => !r.actual.length).length;
  let staticHits = tp.filter((a) => a.e.kind !== "association"),
    declared = known.flatMap((r) => r.t.expected).filter((e) => e.declared);
  return {
    n: rows.length,
    unknown: rows.length - known.length,
    tp: tp.length,
    fp: fp.length,
    fn: fn.length,
    tn: cn,
    cp,
    cfp: negative.length - cn,
    cfn: positive.length - cp,
    hiTP: tp.filter((a) => high(a.x)).length,
    hiFP: fp.filter(high).length,
    actors: tp.filter((a) => a.actors).length,
    severity: staticHits.filter((a) => a.severity).length,
    fix: staticHits.filter((a) => a.fix).length,
    staticHits: staticHits.length,
    declared: declared.length,
    got: tp.filter((a) => a.e.declared).length,
    critical: known
      .flatMap((r) => r.actual)
      .filter((a) => a.level === "Critical" && /Files/.test(a.label)).length,
  };
}
const rate = (tp, fp, fn) => [
  tp,
  fp,
  fn,
  percent(tp, tp + fp),
  percent(tp, tp + fn),
  percent(2 * tp, 2 * tp + fp + fn),
];
function tables(rows) {
  let all = [
    ["All", rows],
    ["Development", rows.filter((r) => r.t.id <= holdout)],
    ["Held out", rows.filter((r) => r.t.id > holdout)],
  ];
  for (let field of ["game", "category"])
    for (let tag of [...new Set(rows.map((x) => x.t[field]))].sort())
      all.push([field + " · " + tag, rows.filter((r) => r.t[field] === tag)]);
  function table(header, func) {
    return (
      "| " +
      header +
      " |\n|" +
      header
        .split("|")
        .map(() => " --- ")
        .join("|") +
      "|\n" +
      all
        .filter(([, a]) => a.length)
        .map(([tag, a]) => "| " + [tag, ...func(stats(a))].join(" | ") + " |")
        .join("\n")
    );
  }
  return [
    "## Individual warnings or associations",
    table(
      "Slice | Cases | Unknown | TP | FP | FN | Precision | Recall | F1 | High confidence precision | Severity | Owners | Fix intent",
      (s) => [
        s.n,
        s.unknown,
        ...rate(s.tp, s.fp, s.fn),
        percent(s.hiTP, s.hiTP + s.hiFP),
        percent(s.severity, s.staticHits),
        percent(s.actors, s.tp),
        percent(s.fix, s.staticHits),
      ],
    ),
    "## Entire configurations",
    table(
      "Slice | TP | FP | FN | Precision | Recall | F1 | TN | False positive rate",
      (s) => [...rate(s.cp, s.cfp, s.cfn), s.tn, percent(s.cfp, s.tn + s.cfp)],
    ),
  ].join("\n\n");
}
function ledger(rows) {
  const label = (e) =>
    e.kind + " " + e.ids.join("+") + (e.match ? " " + e.match.source : "");
  return (
    "| ID | Game | Synthetic scenario | Expected | Matched | Missed | Extra | Other discrepancies |\n|---|---|---|---|---|---|---|---|\n" +
    rows
      .map((r) => {
        let d = r.unknown
          ? [r.unknown]
          : r.hits.flatMap((h) => [
              ...(!h.actors ? ["owners " + h.x.ids.join("+")] : []),
              ...(h.e.level && !h.severity
                ? ["severity " + h.x.level + " vs " + h.e.level]
                : []),
              ...(h.e.fix && !h.fix ? ["fix intent unverified"] : []),
            ]);
        function clean(v) {
          return String(v)
            .replace(/[|\r\n]/g, "/")
            .replaceAll("<", "&lt;");
        }
        let extra = [...new Set((r.extra || []).map((x) => x.label))];
        return (
          "| " +
          [
            r.t.id,
            r.t.game,
            r.t.name,
            r.t.expected.map(label).join(", ") ||
              (r.t.unknown ? "unsupported" : "no warning"),
            r.hits?.length ?? "—",
            r.misses?.map(label).join(", ") || "",
            extra.slice(0, 3).join(", ") +
              (extra.length > 3 ? " (+" + (extra.length - 3) + ")" : ""),
            d.join(", "),
          ]
            .map(clean)
            .join(" | ") +
          " |"
        );
      })
      .join("\n")
  );
}
async function run() {
  let tmp = fs.mkdtempSync(p.join(os.tmpdir(), "ms-accuracy-")),
    rows = [];
  try {
    for (let t of cases) {
      if (process.argv.includes("--development") && t.id > holdout) continue;
      try {
        rows.push(
          t.unknown
            ? { t, unknown: t.unknown }
            : score(t, await scenario(t, p.join(tmp, String(t.id)))),
        );
      } catch (e) {
        rows.push({
          t,
          unknown: String(e.message).replaceAll(tmp, "<fixtures>"),
        });
        process.exitCode = 1;
      }
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  let s = stats(rows);
  console.log(s);
  if (process.env.MODScope_DEBUG || process.env.MODSCOPE_DEBUG)
    for (let r of rows)
      if (r.unknown || r.misses.length || r.extra.length)
        console.log(
          r.t.id,
          r.t.name,
          r.unknown || "",
          r.misses?.map((x) => x.kind),
          r.extra?.slice(0, 3),
        );
  let intro = [
    "# Diagnostic accuracy benchmark",
    "Run node tests/accuracy/run.js from the repository root. Use --development to omit the held-out cases. Override MODSCOPE_ROOT to run another checkout and MODSCOPE_REPORT to change the report destination.",
    "All cases are synthetic. No case estimates the probability of a real game crashing. Positive labels describe specific defects, conflicts, diagnostic checks or log associations, never runtime causality. A negative case is compatible under the tested rules only. The fixture names and metadata describe invented packages. All cases were specified by a separate benchmark author before running the benchmark. No external adjudication or population sampling was available.",
    "The release uses " +
      rows.length +
      " cases including " +
      (s.tn + s.cfp) +
      " expected negatives, " +
      (s.cp + s.cfn) +
      " expected positives and " +
      s.unknown +
      " unsupported or inconclusive cases. IDs after " +
      holdout +
      " form a separate holdout slice. The development split informed defect investigation. The holdout was withheld from development runs and scored once the rules were implemented. This is a small engineering check on authored fixtures, not an independent sample of players.",
    "## Engineering targets",
    "* High confidence precision " +
      percent(s.hiTP, s.hiTP + s.hiFP) +
      " (" +
      s.hiTP +
      " correct, " +
      s.hiFP +
      " extra). Target at least 95%.",
    "* All supported issue recall " +
      percent(s.tp, s.tp + s.fn) +
      " (includes weaker diagnostics). Target at least 90% for deterministic conflicts. See separate categories below.",
    "* Expected negative cases with any warning " +
      percent(s.cfp, s.cfp + s.tn) +
      ". Target under 5%.",
    "* Missing explicit metadata requirements matched " +
      s.got +
      " of " +
      s.declared +
      " (" +
      percent(s.got, s.declared) +
      "). Target 100%.",
    "* Critical Files findings " +
      s.critical +
      ". Target zero based solely on shared paths.",
    "## Measurement",
    "Warnings from Low through Critical, plus scan errors, are counted. Informational overlap notices are excluded. A parser warning repeating the same mod’s structured error is deduplicated. A match requires an expected issue family, the declared evidence pattern in the title, category or file, and at least one expected owner. Each prediction can match only one label. Extra findings count even when a different finding was correct. No meaningful universe of issue-level true negatives exists, so TN is measured per configuration. A positive configuration is detected only when at least one expected issue matches. Unsupported cases are reported outside the rate denominators. A dash means no denominator.",
    "The Logs slice tests reported package associations, plus grouping and normal-line controls in selected cases. No severity or fix grading is assigned to log associations. Confirmed and Strong (or High confidence) are high confidence. Exact affected-owner sets, severity agreement and recommended-action intent are graded among matched items only. Fix intent is a lexical check against predeclared intervention families, not proof that a change works. No external config changes are performed. The game and category slices use the primary subject of each scenario, including all extra findings on that fixture.",
    tables(rows),
    ...(process.env.MODSCOPE_ROOT
      ? []
      : [
          "## Review of differences",
          "The [original implementation](docs/accuracy-before.md) had 191 extra predictions, including a large number of pairwise registration or file overlaps, with a strong contribution from the deliberately busy 100-provider fixture. Its seven misses included a culture suppressed by a replacement, array removal and clear operations, a missing Highlander requirement, an expansion mismatch, an empty module and a truncated plugin. Raw counts depend on grouping and the benchmark treats scan errors as warnings.",
          "Case 64 remains scored as an extra warning. Its original negative label assumes a lone 1.4 directory is inactive on RimWorld 1.5. The [folder guide](https://rimworldwiki.com/wiki/Modding_Tutorials/Mod_Folder_Structure) documents fallback to the newest compatible directory when no LoadFolders.xml is present. The scanner follows that rule. A separate regression verifies fallback. We retained the original label and did not change the denominator.",
          "Severity differs on the suppressed culture, unclosed script, framework version and advisory ordering. The expansion recommendation asks the user to verify the selected edition. This falls outside the intervention pattern used by the fix checker. No automated fix was applied or tested in game.",
          "The three unsupported cases concern Bethesda records in archives, generated runtime templates and compressed save payloads. They are explicit boundary cases and are not executed. Static labels do not measure an ability to establish genuine crash causality. The public checks are separate in [Public validation](docs/Public-validation.md).",
        ]),
    "## Per-case discrepancy ledger",
    "Evidence patterns use slash in place of regex alternation in this table. See tests/accuracy/cases.js for original expected labels. Up to three distinct extra warning names are displayed per row, while metrics count every warning.",
    ledger(rows),
  ];
  put(report, intro.join("\n\n") + "\n");
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
