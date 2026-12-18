// Patch Builder planning. Pure reads: turns scan findings into operations with a
// confidence tier, the inputs they depend on (with SHA-256) and the choices the
// user still has to make. Nothing here writes a file.
const fs = require("fs");
const { sha } = require("./util");
const { merge, open } = require("./merge");
const ck3 = require("./ck3"),
  rim = require("./rimworld"),
  xcom = require("./xcom");
const compatch = require("./compatch"),
  onaction = require("./onaction"),
  loadtime = require("./loadtime"),
  { precedence } = require("./ck3rules");

const GAMES = { 1158310: "ck3", 294100: "rimworld", 268500: "xcom" };
const supported = (id) => !!GAMES[id];
const idOf = (...x) => sha(JSON.stringify(x)).slice(0, 16);
const input = (s, i, file) => ({
  mod: s.mods[i].id,
  name: s.mods[i].name,
  i,
  file,
  h: sha(fs.readFileSync(file)),
});
// Does the merged result differ from what the last-loaded copy already gives?
function needed(entries, winner) {
  if (entries.some(open)) return true;
  let keep = entries.filter((e) => e.value);
  if (keep.length !== winner.size) return true;
  return keep.some((e) => winner.get(e.key)?.norm !== e.value.norm);
}
// Matches "compat", "compatch", "compatibility", "patch" and "fix" as words or parts.
const COMPAT = /compat|patch|\bfix(es)?\b/i;
function ck3Op(f, s) {
  let c = ck3.candidate(f, s);
  if (c.tier) return c;
  let loaded = c.rows.map((r) => ({ r, ...ck3.load(r.file, c.path) })),
    base = c.base ? ck3.load(c.base, c.path) : null;
  let kinds = new Set(
    [...loaded, base].filter(Boolean).map((x) => x.kind + (x.lang || "")),
  );
  if (kinds.size > 1)
    return {
      tier: "Report only",
      reason: "Copies disagree on file type or language.",
    };
  // CK3 reads only the last copy of a same-path file, so a definition an earlier
  // copy has and a later copy lacks was dropped on purpose (often by a compatch).
  // A compatch or submod that loads later and owns this file decides it: copies
  // it supersedes are left out, so its removals and emptied files stand.
  let { keep, dropped } = compatch.supersede(
    s.mods,
    loaded.map((x) => ({ i: x.r.i, x })),
  );
  let merging = keep.map((k) => k.x),
    superseded = dropped.map((d) => ({
      mod: s.mods[d.row.i].id,
      name: s.mods[d.row.i].name,
      by: s.mods[d.by.i].name,
      strength: d.by.strength,
      why: d.by.why,
    }));
  const last = s.mods[loaded.at(-1).r.i].name;
  if (merging.length < 2)
    return {
      tier: "Resolved",
      reason:
        last +
        " loads last and supersedes the other copies (" +
        superseded.map((x) => x.why).join("; ") +
        "), so the game already uses the intended file.",
      superseded,
    };
  let entries = merge(
    base?.map || null,
    merging.map((x) => ({ mod: s.mods[x.r.i].id, map: x.map })),
    { wholeFile: true },
  );
  // on_action hooks that mods only appended combine the way the game would.
  if (c.path.startsWith("common/on_action/"))
    for (let e of entries) {
      if (e.state !== "conflict") continue;
      let v = onaction.combine(
        ck3.statements,
        e,
        merging.map((x) => ({ mod: s.mods[x.r.i].id, v: x.map.get(e.key) })),
      );
      if (v)
        Object.assign(e, {
          state: "union",
          value: { norm: v.norm, text: v.text },
        });
    }
  if (!needed(entries, loaded.at(-1).map))
    return {
      tier: "Resolved",
      reason:
        "The last-loaded copy (" + last + ") already contains every change.",
      ...(superseded.length && { superseded }),
    };
  let warnings = [];
  // A compatch whose role is known (it superseded a copy) needs no warning.
  let roles = new Set(dropped.map((d) => d.by.i));
  let compat = merging.filter(
    (x) => COMPAT.test(s.mods[x.r.i].name) && !roles.has(x.r.i),
  );
  if (compat.length)
    warnings.push(
      "A provider looks like a compatibility mod (" +
        compat.map((x) => s.mods[x.r.i].name).join(", ") +
        "). Check that the patch should override it.",
    );
  return {
    kind: "ck3." + loaded[0].kind,
    target: c.path,
    title: c.path,
    out: c.path,
    inputs: loaded.map((x) => input(s, x.r.i, x.r.file)),
    base: base ? { file: c.base, h: sha(fs.readFileSync(c.base)) } : null,
    entries,
    warnings,
    tier: entries.some(open) || warnings.length ? "Assisted" : "Safe",
    meta: {
      lang: loaded[0].lang,
      bom: loaded.some((x) => x.bom) || loaded[0].kind === "loc",
    },
    reason:
      (base
        ? "Merged against the game's own copy of this file."
        : "No game copy of this file, so each mod's definitions are combined.") +
      (superseded.length
        ? " Left out, because a later mod already decided them: " +
          superseded.map((x) => x.name + " (" + x.why + ")").join("; ") +
          "."
        : "") +
      (entries.some((e) => e.state === "union")
        ? " Hooks that mods added to the same on_action are combined, as the game does across files."
        : ""),
    rule: precedence(c.path).detail,
    superseded,
  };
}
function rimOp(f, s, index) {
  let c = rim.candidate(f, s, index);
  if (c.tier) return c;
  let all = [c.base, ...c.providers]
    .filter(Boolean)
    .map((r) => ({ r, ...rim.load(s, r, c.type, c.name) }));
  if (new Set(all.map((x) => x.attrs)).size > 1)
    return {
      tier: "Report only",
      reason: "Copies use different inheritance attributes.",
    };
  let base = c.base ? all[0] : null,
    loaded = c.base ? all.slice(1) : all;
  let entries = merge(
    base?.map || null,
    loaded.map((x) => ({ mod: s.mods[x.r.i].id, map: x.map })),
  );
  if (!needed(entries, loaded.at(-1).map))
    return {
      tier: "Resolved",
      reason: "The last-loaded definition already contains every change.",
    };
  let warnings = [];
  let touched = entries
    .filter((e) => e.state !== "unchanged")
    .map((e) => e.key);
  for (let k of touched) {
    let re = new RegExp("/" + k + "(?![\\w])");
    if (index.xpaths.some((x) => re.test(x)))
      warnings.push(
        "Another mod's XML patch edits <" +
          k +
          "> on some Defs. The patch may override it.",
      );
  }
  return {
    kind: "rimworld.def",
    target: "def/" + c.type + "/" + c.name,
    title: c.type + " " + c.name,
    out: "Patches/ModScope_Compatibility.xml",
    type: c.type,
    name: c.name,
    inputs: loaded.map((x) => input(s, x.r.i, x.file)),
    base: base ? { file: base.file, h: sha(fs.readFileSync(base.file)) } : null,
    entries,
    warnings,
    tier: entries.some(open) || warnings.length ? "Assisted" : "Safe",
    reason: base
      ? "Field changes compared with the official definition."
      : "No official definition, so only identical or one-sided fields combine.",
  };
}
function xcomOp(f, s, g) {
  let c = xcom.candidate(f, s, g);
  if (c.tier) return c;
  let groups = new Map();
  for (let r of c.rows) {
    if (!groups.has(r.raw))
      groups.set(r.raw, { value: { norm: r.raw, text: r.raw }, mods: [] });
    groups.get(r.raw).mods.push(s.mods[r.i].id);
  }
  let k = c.rows.at(-1),
    w = c.prediction,
    name = (i) => s.mods[i].name || s.mods[i].id;
  if (w) groups.get(w.raw).current = true;
  let warnings = w
    ? [
        name(w.winner) +
          " loads last of these, so the game uses " +
          w.raw +
          " now (predicted from " +
          w.basis +
          ").",
        w.roots.length
          ? "Put the patch folder in " +
            w.roots[0] +
            " so it loads after every enabled mod."
          : "No mod folder lets the patch load after every enabled mod, so it may be overridden.",
        "The game does not guarantee folder order. After building, start the game once and use Check outcome.",
      ]
    : [
        "XCOM 2 merges mod settings in an order ModScope could not work out here, so the patch may not win. After building, start the game once and use Check outcome.",
      ];
  return {
    kind: "xcom.ini",
    target: c.path + "/" + c.section + "/" + c.key,
    title: "[" + k.section + "] " + k.key,
    out: "Config/" + c.fileName,
    section: k.section,
    key: k.key,
    inputs: c.rows.map((r) => input(s, r.i, r.file)),
    base: null,
    entries: [
      {
        key: c.section + "/" + c.key,
        state: "conflict",
        base: null,
        options: [...groups.values()],
      },
    ],
    warnings,
    ...(w && {
      order: { winner: s.mods[w.winner].id, basis: w.basis, roots: w.roots },
    }),
    tier: "Assisted",
    reason: "Mods assign different values to one setting.",
  };
}
// Full plan with merge texts. Used by the build; trim() makes the UI copy.
function planFull(s, g) {
  let game = GAMES[s.gameId];
  if (!game) return { supported: false, ops: [], report: [] };
  let index = game === "rimworld" ? rim.patchIndex(s) : null,
    ops = [],
    report = [],
    seen = new Set();
  for (let f of s.findings || []) {
    let match =
      game === "ck3"
        ? f.category === "Files" && f.title === "Different content at one path"
        : game === "rimworld"
          ? f.category === "Definitions" &&
            f.rule === "rimworld.defName" &&
            /^Competing def\//.test(f.title)
          : f.category === "Definitions" &&
            /^Competing assignments • /.test(f.title);
    if (!match) continue;
    // Version-control and editor folders shipped inside a mod (.git, .vscode) are
    // never read by the game, so they are not conflicts.
    if (game === "ck3" && /(^|\/)\.[^/]+(\/|$)/.test(f.file || "")) continue;
    let target = f.file + "|" + f.title;
    if (seen.has(target)) continue;
    seen.add(target);
    let op;
    try {
      op =
        game === "ck3"
          ? ck3Op(f, s)
          : game === "rimworld"
            ? rimOp(f, s, index)
            : xcomOp(f, s, g);
    } catch (e) {
      op = {
        tier: "Report only",
        reason: "Could not read safely: " + e.message,
      };
    }
    if (op.kind)
      ops.push({ id: idOf(op.kind, op.target), game, ...op, finding: f.id });
    else
      report.push({
        target: game === "ck3" ? f.file : f.title,
        finding: f.id,
        ...op,
      });
  }
  if (game === "ck3")
    try {
      let taken = new Set(ops.map((o) => o.out.toLowerCase()));
      for (let op of loadtime.duplicates(s, taken, input))
        ops.push({ id: idOf(op.kind, op.target), game, ...op, finding: null });
    } catch (e) {
      report.push({
        target: "Load time",
        tier: "Report only",
        reason: "Duplicate check skipped: " + e.message,
      });
    }
  ops.sort((a, b) =>
    a.tier === b.tier
      ? a.title.localeCompare(b.title)
      : a.tier === "Safe"
        ? -1
        : 1,
  );
  return {
    supported: true,
    game,
    gameId: s.gameId,
    version: s.version,
    time: s.time,
    ops,
    report,
    ...(game === "ck3" && { load: loadtime.notes(s) }),
  };
}
const cut = (x, n = 600) => (x && x.length > n ? x.slice(0, n) + "\n…" : x);
// What the review screen needs: counts, open choices and short previews.
function trim(plan) {
  return {
    ...plan,
    ops: plan.ops.map(({ entries, ...op }) => ({
      ...op,
      counts: {
        total: entries.filter((e) => e.value || open(e)).length,
        combined: entries.filter((e) => e.state === "single").length,
        open: entries.filter(open).length,
      },
      choices: entries.filter(open).map((e) => ({
        key: e.key,
        base: cut(e.base?.text),
        options: e.options.map((o) => ({
          mods: o.mods,
          text: cut(o.value?.text),
          ...(o.current && { current: true }),
        })),
      })),
    })),
  };
}
const plan = (s, g) => trim(planFull(s, g));
module.exports = { plan, planFull, supported, GAMES };
