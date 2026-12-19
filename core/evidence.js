const { createHash } = require("crypto");
const digest = (x) =>
  createHash("sha256").update(JSON.stringify(x)).digest("hex").slice(0, 24);
const impact = {
  Dependency:
    "The dependent content may fail to load or lack required features.",
  Duplicate:
    "The selected copy may differ from the version you intended to use.",
  Order:
    "Initialization or override order may differ from the declared sequence.",
  Replacement: "Base content in this directory may no longer be available.",
  References: "The referenced feature may fail when the game evaluates it.",
  Files:
    "A provider may mask earlier content if the engine replaces this file.",
  Definitions:
    "The same identifier can resolve differently depending on the engine and active providers.",
  Syntax:
    "The engine may skip the malformed block or stop processing this file.",
  Incompatible: "The declared combination may not work as intended.",
  Version: "Behaviour with this version is unverified.",
  Parse:
    "A damaged or unsupported file may leave part of the installation unverified.",
  Coverage: "Some rules could not be evaluated.",
};
const levels = ["Critical", "High", "Moderate", "Low", "Informational"];
// Shown in the Evidence dialog for every finding. Kept here, not on each finding.
const RISK =
  "Changing providers or order may invalidate a save. Verify the same scenario in a duplicate playset with a copied save.";
// Definitions rows are most of a scan result (46 of 60 MB on 128 overlapping
// mods). What is stored: no parser flags, the kind only where it differs from the
// first row, a 16-hex value, and the sample text only for the first row
// of each distinct value (at most 4). Every row keeps its key: the Patch Builder
// filters rows by it. The finding id is still computed from the
// full rows, so labels and reviews keep matching. Rows are copied, never changed:
// the analysis keeps using the originals.
const DROP = new Set(["ck3", "engine", "archive"]);
function slim(rows) {
  if (!Array.isArray(rows) || !rows.length) return rows;
  const first = rows[0],
    samples = new Set();
  return rows.map((x, n) => {
    if (!x || typeof x !== "object") return x;
    const o = {};
    for (const k in x) {
      if (DROP.has(k)) continue;
      if (n && k === "kind" && x[k] === first?.kind) continue;
      o[k] = x[k];
    }
    if (typeof o.val === "string" && o.val.length === 64)
      o.val = o.val.slice(0, 16);
    if ("sample" in o) {
      if (samples.has(o.val) || samples.size >= 4) delete o.sample;
      else samples.add(o.val);
    }
    return o;
  });
}
function collector(g, mods) {
  const findings = [],
    buckets = levels.map(() => []),
    counts = levels.map(() => 0);
  function issue(
    category,
    severity,
    title,
    ids,
    action,
    file = "",
    strength = "Confirmed",
    details = [],
    extra = {},
  ) {
    ids = [...new Set(ids)].filter((i) => mods[i]);
    let entries = ids.map((i) => mods[i]);
    let active = entries.filter((m) => m.enabled === true);
    let scope =
      active.length === entries.length
        ? "Enabled"
        : entries.some((m) => m.enabled == null)
          ? "Activation unverified"
          : "Includes disabled content";
    let observed =
      category === "Files" ||
      category === "Definitions" ||
      category === "Incompatible" ||
      category === "Duplicate" ||
      category === "Order";
    if (observed && active.length < 2 && entries.length > 1)
      severity = "Informational";
    if (category === "Dependency" && entries[0]?.enabled === false)
      severity = "Informational";
    if (!active.length && scope !== "Enabled" && category !== "Coverage") {
      if (entries.every((m) => m.enabled === false)) severity = "Informational";
      else if (severity === "High" || severity === "Critical") severity = "Low";
    }
    // Reserve capacity for actionable evidence even on asset-heavy conversions.
    let n = levels.indexOf(severity);
    if (n < 0) n = 2;
    counts[n]++;
    if (buckets[n].length >= (n === 4 ? 6000 : 5000)) return;
    let rule =
      extra.rule ||
      category.toLowerCase() +
        "." +
        String(title)
          .split(/[•:]/)[0]
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, ".")
          .slice(0, 60);
    let key = digest([
      g.id,
      category,
      title,
      file,
      entries.map((m) => m.path).sort(),
    ]);
    let id = digest([
      key,
      g.build,
      g.version,
      entries.map((m) => [m.digest, m.enabled, m.pos, m.version, m.requires]),
      severity,
      strength,
      action,
      details,
    ]);
    let expected =
      extra.expected ??
      (severity === "Informational" &&
        /identical bytes|matching record|matching definition|expected override/i.test(
          title,
        ));
    let explanation =
      extra.explanation ||
      (category === "Dependency"
        ? "The indexed providers were checked against the current requirement and activation data."
        : category === "Files"
          ? "Relative paths were normalized and file contents compared by SHA-256."
          : category === "Definitions"
            ? "The parser found records that target the same identifier."
            : category === "Order"
              ? "The current sequence was checked against declared ordering constraints."
              : title);
    buckets[n].push({
      key,
      id,
      category,
      severity: levels[n],
      title,
      ids,
      action,
      file,
      strength,
      details: category === "Definitions" ? slim(details) : details,
      ...(extra.shown && extra.shown !== file && { shown: extra.shown }),
      scope,
      automatic: false,
      rule,
      expected,
      explanation,
      evidence:
        extra.evidence ||
        [
          title,
          file,
          // The first 8 providers; the mod table in the dialog lists them all.
          entries
            .slice(0, 8)
            .map((m) => m.name + " (" + (m.pos ?? "?") + ")")
            .join(", ") +
            (entries.length > 8 ? " +" + (entries.length - 8) + " more" : ""),
        ]
          .filter(Boolean)
          .join(" · "),
      consequence:
        extra.consequence ||
        (severity === "Informational"
          ? "No failure established from this observation."
          : impact[category] ||
            "This feature may behave differently at runtime."),
    });
  }
  function summarize() {
    for (let b of buckets) findings.push(...b);
    const installed = mods.filter((m) => !m.missing);
    let parsed = installed.filter(
      (m) => m.metadataState === "Parsed" && !m.partial,
    ).length;
    let partial = installed.filter(
      (m) => m.partial || m.metadataState === "Invalid",
    ).length;
    let open = findings.filter((f) => f.severity !== "Informational"),
      confirmed = open.filter((f) => f.strength === "Confirmed").length;
    return {
      findings,
      omitted: counts.reduce((a, b) => a + b, 0) - findings.length,
      stats: {
        installed: installed.length,
        active: installed.filter((m) => m.enabled).length,
        unknown: installed.filter((m) => m.enabled == null).length,
        parsed,
        partial,
        confirmed,
        potential: open.length - confirmed,
        expected: findings.filter((f) => f.expected).length,
        missing: open.filter(
          (f) =>
            f.category === "Dependency" &&
            /missing|disabled requirement/i.test(f.title),
        ).length,
      },
    };
  }
  return { issue, summarize };
}
module.exports = { collector, slim, RISK };
