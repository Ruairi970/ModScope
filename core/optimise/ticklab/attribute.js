// Tick Lab attribution. timer_dump splits tick time by game system, not by
// script, so per-mod blame comes from named rows (print_ai_timings, or any other
// profile row that names a script object) mapped onto the static index, plus A/B
// benchmark runs. A name that matches no script object is "Game or unknown":
// nothing is guessed.
const { lookup } = require("./patterns");

// Kinds tried in order for a bare name. An explicit "kind:name" or a row.kind
// narrows the search.
const KINDS = [
  "event",
  "on_action",
  "scripted_effect",
  "scripted_trigger",
  "script_value",
  "decision",
  "interaction",
];
const ALIAS = {
  events: "event",
  on_actions: "on_action",
  scripted_effects: "scripted_effect",
  scripted_triggers: "scripted_trigger",
  script_values: "script_value",
  decisions: "decision",
  character_interactions: "interaction",
  character_interaction: "interaction",
};
const TOP = 50; // static hits inside the top 50 profiled nodes are "Fix first"
const num = (x) => {
  const n = Number(String(x ?? "").replace(/,/g, ""));
  return Number.isFinite(n) ? n : 0;
};

// rows: [{ name, ms, hits?, kind? }]. idx: patterns() index. mods: scan mods.
function attribute(rows, idx, mods) {
  let total = 0;
  const merged = new Map();
  for (const r of rows || []) {
    let name = String(r.name ?? "").trim(),
      kind = r.kind ? ALIAS[r.kind] || r.kind : null;
    const m = /^([a-z_]+):(.+)$/i.exec(name);
    if (!kind && m && (KINDS.includes(m[1]) || ALIAS[m[1]])) {
      kind = ALIAS[m[1]] || m[1];
      name = m[2].trim();
    }
    if (!name) continue;
    const key = (kind || "") + "|" + name.toLowerCase();
    const x = merged.get(key) || { name, kind, ms: 0, hits: 0 };
    x.ms += num(r.ms);
    x.hits += num(r.hits);
    merged.set(key, x);
    total += num(r.ms);
  }
  const out = [];
  for (const x of merged.values()) {
    let found = null;
    for (const k of x.kind ? [x.kind] : KINDS) {
      const defs = lookup(idx, k, x.name);
      if (defs.length) {
        found = { kind: k, defs };
        break;
      }
    }
    const row = {
      node: x.name,
      ms: round(x.ms),
      hits: x.hits,
      msPerHit: x.hits ? round(x.ms / x.hits, 4) : null,
      share: total ? round((100 * x.ms) / total) : 0,
      kind: found ? found.kind : x.kind || "other",
      mod: null,
      modName: "Game or unknown",
      file: null,
      line: null,
      others: [],
    };
    if (found) {
      // on_actions combine: every definition counts, so the row names them all
      // and no single winner.
      const all =
        found.kind === "on_action"
          ? found.defs
          : idx.defs.get(found.kind + ":" + x.name.toLowerCase()) || [];
      const w = found.kind === "on_action" ? null : found.defs[0];
      if (w) {
        row.mod = w.i;
        row.modName = mods[w.i]?.name || "Mod " + w.i;
        row.file = w.path;
        row.line = w.line;
      } else row.modName = "Combined (" + all.length + " definitions)";
      row.others = [
        ...new Set(
          all
            .filter((d) => d !== w)
            .map((d) => mods[d.i]?.name || "Mod " + d.i),
        ),
      ];
    }
    out.push(row);
  }
  out.sort((a, b) => b.ms - a.ms);
  out.forEach((r, n) => (r.rank = n + 1));
  const groups = new Map();
  for (const r of out) {
    const k =
      r.mod ??
      (r.kind === "on_action" && r.others.length ? "combined" : "unknown");
    const g = groups.get(k) || {
      mod: r.mod,
      name:
        r.mod == null
          ? r.modName.startsWith("Combined")
            ? "Combined on_actions"
            : "Game or unknown"
          : r.modName,
      ms: 0,
      rows: 0,
    };
    g.ms += r.ms;
    g.rows++;
    groups.set(k, g);
  }
  const perMod = [...groups.values()]
    .map((g) => ({
      ...g,
      ms: round(g.ms),
      share: total ? round((100 * g.ms) / total) : 0,
    }))
    .sort((a, b) => b.ms - a.ms);
  return { rows: out, perMod, total: round(total) };
}

// Tone for each static hit: "Fix first" when it sits inside one of the top 50
// profiled nodes, otherwise "For information". Without a profile every hit is
// for information: a static pattern alone proves no cost.
function rank(hits, attributed) {
  const top = new Set(
    (attributed?.rows || [])
      .filter((r) => r.rank <= TOP && r.file)
      .map((r) => r.kind + ":" + r.node.toLowerCase()),
  );
  const files = new Set(
    (attributed?.rows || [])
      .filter((r) => r.rank <= TOP && r.file)
      .map((r) => r.file),
  );
  return hits.map((h) => ({
    ...h,
    tone: (
      h.object
        ? top.has(h.object.kind + ":" + String(h.object.name).toLowerCase())
        : files.has(h.file)
    )
      ? "warning"
      : "info",
  }));
}
function round(x, d = 2) {
  const f = 10 ** d;
  return Math.round(x * f) / f;
}

module.exports = { attribute, rank, KINDS, TOP };
