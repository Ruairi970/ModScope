const fs = require("fs"),
  p = require("path"),
  { lower } = require("./discovery");
function engineFor(id) {
  const spec = {
    1158310: ["ck3", /\.(txt|gui|yml)$/],
    268500: ["xcom", /\.ini$/],
    294100: ["rimworld", /\.xml$/],
  }[id];
  if (!spec) return {};
  return { ...require("./" + spec[0]), matches: spec[1] };
}
const meta = (path) =>
  /^(?:thumbnail\.(?:png|jpg)|descriptor\.mod|modpreview\.jpg|[^/]+\.xcommod|\.metadata\/metadata\.json|readme(?:\.\w+)?|changelog(?:\.\w+)?|about\/(?:about\.xml|preview\.png|publishedfileid\.txt|manifest\.xml|modicon\.png))$/.test(
    path,
  );
function fileAnalysis({ g, a, mods, db, issue, order }) {
  const rows = db.prepare("select * from providers where path=? order by i");
  const proposed = [];
  order.result?.forEach((x, i) => (proposed[x] = i));
  for (let { path } of db
    .prepare("select path from providers group by path having count(*)>1")
    .iterate()) {
    let group = rows.all(path),
      ids = group.map((x) => x.i),
      same = new Set(group.map((x) => x.h)).size === 1;
    // Descriptor-level files (thumbnail, descriptor, About folder) are read by
    // launchers, not by the game. Equal copies of them are not an overlap.
    if (same && meta(path)) continue;
    let active = group.filter((x) => mods[x.i].enabled === true),
      differs = new Set(active.map((x) => x.h)).size > 1;
    let loose = active.every((x) => !x.file.includes("!")),
      ordered =
        loose &&
        require("./games").paradox(g.id) &&
        active.length >= 2 &&
        active.every((x) => mods[x.i].pos) &&
        new Set(active.map((x) => mods[x.i].pos)).size === active.length;
    let asset = /\.(dds|png|tga|jpg|ogg|wav|mesh|ttf)$/.test(path);
    let expected =
        same ||
        (ordered &&
          asset &&
          active
            .slice(1)
            .some((x) =>
              mods[x.i].needs.some((parent) =>
                active.some((y) => y.i === parent),
              ),
            )),
      action = same
        ? "Identical contents. No change needed on this evidence."
        : "Compare providers. Merge behaviour or active order unknown.";
    if (
      !same &&
      /\.(json|ini)$/.test(path) &&
      group.length === 2 &&
      fs.existsSync(p.join(a.vanilla, path))
    )
      try {
        group[0].baseComparison = require("./threeway")(
          p.join(a.vanilla, path),
          group[0].file,
          group[1].file,
        ).slice(0, 100);
      } catch {}
    if (!same && ordered) {
      let winner = active.at(-1);
      action =
        "Last enabled loose file: " +
        mods[winner.i].name +
        ". Check whether the replacement is intended. This does not establish definition priority.";
      for (let x of active)
        x.effect =
          x === winner ? "Last loose provider" : "Shadowed at this path";
      if (order.result && order.preview.length < 150) {
        let predicted = active.reduce((best, x) =>
          proposed[x.i] > proposed[best.i] ? x : best,
        );
        if (predicted !== winner)
          order.preview.push(
            path +
              " • last loose provider changes from " +
              mods[winner.i].name +
              " to " +
              mods[predicted.i].name,
          );
      }
    }
    if (g.id === "268500" && path.endsWith(".ini"))
      action =
        "Inspect individual configuration operations. The file name alone does not imply a conflict.";
    const distinct = new Set(
      group.map((x) =>
        lower(p.relative(mods[x.i].path, x.file)) === path
          ? p.relative(mods[x.i].path, x.file).split(p.sep).join("/")
          : path,
      ),
    );
    if (distinct.size > 1)
      action +=
        " Casing differs. Check case sensitivity on the target filesystem.";
    issue(
      "Files",
      differs && loose && /\.(dll|exe)$/.test(path)
        ? "Moderate"
        : "Informational",
      same ? "Identical bytes" : "Different content at one path",
      ids,
      action,
      path,
      "Confirmed",
      group,
      // The path as the first provider spells it, for display. `path` stays
      // lower case for matching.
      { rule: "files.sha256", expected, shown: [...distinct][0] },
    );
  }
}
function genericAnalysis({ defs, issue, mods }) {
  for (let [key, group] of defs) {
    if (group[0].ck3 || group[0].xcom || group[0].rimworld || group[0].engine)
      continue;
    let ids = [...new Set(group.map((x) => x.i))];
    if (ids.length < 2) continue;
    let same = new Set(group.map((x) => x.val)).size === 1,
      kind = group[0].kind;
    issue(
      "Definitions",
      "Informational",
      (same ? "Matching " : "Shared ") + kind + " • " + key,
      ids,
      "Review the fields. The engine may use separate namespaces or merge these values.",
      group[0].file,
      "Moderate",
      group,
      { rule: "structured.sharedKey", expected: same },
    );
  }
}
module.exports = { engineFor, fileAnalysis, genericAnalysis };
