// Rescan check (plan section 7, step 3): scan the playset twice in the same
// order, without and then with the patch loaded last, and compare findings.
// The patch must add no High or Critical finding and no new missing reference.
const p = require("path");
const { scan } = require("../scan");

const sev = ["High", "Critical"];
function keyOf(f, mods) {
  return [
    f.category,
    f.title,
    f.ids
      .map((i) => mods[i]?.id)
      .sort()
      .join(","),
  ].join(" | ");
}
async function rescan(s, g, db, built, progress = () => {}) {
  let enabled = s.mods
    .filter((m) => m.enabled === true && m.pos)
    .sort((a, b) => a.pos - b.pos);
  if (enabled.length !== s.mods.filter((m) => m.enabled === true).length)
    return [
      {
        name: "Rescan with patch",
        // Not a pass: the patch is kept, but reported as not rescanned.
        ok: false,
        skipped: true,
        detail: "Skipped: some enabled mods have no known position.",
      },
    ];
  let order = enabled.map((m) => m.path.toLowerCase()),
    extra = [...(g.extra || []), built.stage],
    wrap = (name) => (x) =>
      progress({ ...x, name: name + (x.name ? " • " + x.name : "") });
  let a = await scan(
    { ...g, extra, order },
    db,
    false,
    wrap("Rescan without patch"),
  );
  let b = await scan(
    { ...g, extra, order: [...order, built.dir.toLowerCase()] },
    db,
    false,
    wrap("Rescan with patch"),
  );
  let pi = b.mods.findIndex((m) => p.resolve(m.path) === p.resolve(built.dir));
  if (pi < 0 || b.mods[pi].enabled !== true)
    return [
      {
        name: "Rescan with patch",
        ok: false,
        detail: "The scan did not pick up the patch as an enabled mod.",
      },
    ];
  let old = new Set(a.findings.map((f) => keyOf(f, a.mods)));
  let added = b.findings.filter((f) => !old.has(keyOf(f, b.mods)));
  let serious = added.filter(
    (f) =>
      sev.includes(f.severity) ||
      (["Dependency", "References"].includes(f.category) &&
        f.severity !== "Informational"),
  );
  let checks = [
    {
      name: "No new serious findings",
      ok: !serious.length,
      detail: serious.length
        ? serious
            .slice(0, 8)
            .map((f) => f.severity + ": " + f.title)
            .join("; ")
        : added.length +
          " new informational or low findings, none High, Critical or a new missing reference.",
    },
  ];
  if (built.game === "ck3") {
    let paths = (built.targets || []).map((x) => x.toLowerCase());
    let lost = paths.filter((path) => {
      let f = b.findings.find((x) => x.category === "Files" && x.file === path);
      return !f?.details?.some(
        (r) => r.i === pi && r.effect === "Last loose provider",
      );
    });
    checks.push({
      name: "Patch wins its files",
      ok: !lost.length,
      detail: lost.length
        ? "Not the last provider of: " + lost.join(", ")
        : "The patch is the last loose provider of all " +
          paths.length +
          " merged files.",
    });
  }
  return checks;
}
module.exports = { rescan };
