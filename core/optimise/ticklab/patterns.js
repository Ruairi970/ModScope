// Tick Lab static cost scan (CK3). Report only: it reads the script folders of
// enabled mods and lists patterns that are known to cost tick time. It never
// writes, moves or deletes a file. Script text is parsed with the shared Jomini
// tree parser (core/formats.js script()), which keeps keyless list values and
// line numbers; core/patch statements() throws on keyless values such as the
// event lists inside on_actions, so it cannot read these folders whole.
const fs = require("fs"),
  p = require("path");
const { script } = require("../../formats");

// Sources. tiger = ck3-tiger 1.19.0 (github.com/amtep/tiger, commit a0fc9ac,
// 17 Dec 2026), the validator that tracks CK3 1.19.
const TIGER = "https://github.com/amtep/tiger/blob/a0fc9ac/src/ck3/tables/";
const SRC = {
  iterators: TIGER + "iterators.rs",
  onAction: TIGER + "on_action.rs",
  ideas: "https://github.com/amtep/tiger/wiki/Ideas",
  events: "https://github.com/amtep/tiger/blob/a0fc9ac/src/ck3/data/events.rs",
};

// Global lists of characters that need no scope (Scopes::None in tiger's
// iterators table). living_character and pool_character walk every living or
// pool character; the others are smaller but still global.
const GLOBAL = {
  living_character: "every living character",
  pool_character: "every pool character",
  ruler: "every ruler",
  independent_ruler: "every independent ruler",
  character_with_royal_court: "every character with a royal court",
};
const UNBOUNDED = new Set(["living_character", "pool_character"]);
const ITER = /^(every|any|random|ordered)_(.+)$/;

// A limit that is only this trigger walks the same characters as the narrower
// list named in tiger's iterators table. Suggestions only: equivalence is checked
// again before any rewrite (Patch Builder milestone 2).
const NARROW = {
  "is_ruler = yes": "ruler",
  "is_independent_ruler = yes": "independent_ruler",
  "has_royal_court = yes": "character_with_royal_court",
};

// Per-character pulses from tiger's on_action table, with how often each fires
// for one character and whether it runs for every character or only playable
// ones. Frequency drives severity.
const PULSES = {
  quarterly_playable_pulse: { perYear: 4, who: "playable" },
  yearly_playable_pulse: { perYear: 1, who: "playable" },
  random_yearly_playable_pulse: { perYear: 1, who: "playable" },
  random_yearly_everyone_pulse: { perYear: 1, who: "everyone" },
  three_year_playable_pulse: { perYear: 1 / 3, who: "playable" },
  three_year_pool_pulse: { perYear: 1 / 3, who: "pool" },
  five_year_playable_pulse: { perYear: 0.2, who: "playable" },
  five_year_everyone_pulse: { perYear: 0.2, who: "everyone" },
};
const DEPTH = 4; // links followed from a pulse (on_action -> event -> effect ...)

const FOLDERS = {
  events: "event",
  "common/on_action": "on_action",
  "common/scripted_effects": "scripted_effect",
  "common/scripted_triggers": "scripted_trigger",
  "common/script_values": "script_value",
  "common/decisions": "decision",
  "common/character_interactions": "interaction",
  "common/game_rules": "game_rule",
};
const MAX_FILE = 16 * 1024 * 1024;
const active = (m) => m && !m.missing && !m.plugin && m.enabled !== false;
const lc = (x) => String(x ?? "").toLowerCase();
const block = (n) => Array.isArray(n?.v);
const child = (n, k) => (block(n) ? n.v.find((x) => lc(x.k) === k) : null);

// Script files each enabled mod ships in the folders above, in load order.
// A later mod's file at the same path hides every earlier copy, so only the
// last copy of each path is read [tiger fileset.rs].
function files(mods) {
  const byPath = new Map();
  for (const [i, m] of mods.entries()) {
    if (!active(m) || !m.path) continue;
    for (const dir of Object.keys(FOLDERS)) {
      const root = p.join(m.path, ...dir.split("/"));
      (function walk(d, depth) {
        let names;
        try {
          names = fs.readdirSync(d, { withFileTypes: true });
        } catch {
          return;
        }
        for (const e of names) {
          const abs = p.join(d, e.name);
          if (e.isDirectory() && depth < 8) walk(abs, depth + 1);
          else if (e.isFile() && /\.txt$/i.test(e.name)) {
            const path = lc(p.relative(m.path, abs).replaceAll("\\", "/"));
            const prev = byPath.get(path);
            byPath.set(path, {
              i,
              abs,
              path,
              kind: FOLDERS[dir],
              hidden: prev ? [...prev.hidden, prev.i] : [],
            });
          }
        }
      })(root, 0);
    }
  }
  // Files in one folder load in lexical order of their names, across the game
  // and every mod [tiger fileset.rs].
  return [...byPath.values()].sort((a, b) =>
    a.path < b.path ? -1 : a.path > b.path ? 1 : 0,
  );
}

// Every definition of every object, in load order. Events: the later
// definition of an ID wins unless one sets a higher id_override_priority.
// common/: the later definition wins. on_actions: every definition is kept.
function index(mods, notes = []) {
  const defs = new Map();
  let read = 0;
  for (const f of files(mods)) {
    let text, tree;
    try {
      if (fs.statSync(f.abs).size > MAX_FILE) {
        notes.push(f.path + " (" + mods[f.i].name + "): too large, skipped.");
        continue;
      }
      text = fs.readFileSync(f.abs, "utf8").replace(/^\uFEFF/, "");
      tree = script(text, 4000000);
      read++;
    } catch (e) {
      notes.push(
        f.path + " (" + mods[f.i].name + "): not read (" + e.message + ").",
      );
      continue;
    }
    for (let n = 0; n < tree.length; n++) {
      const x = tree[n];
      let kind = f.kind;
      if (!x.k || !block(x)) continue;
      if (kind === "event" && lc(x.k) === "namespace") continue;
      // Event files may define file-local scripted triggers and effects:
      // `scripted_effect name = { ... }` parses as a keyless value then a block.
      const prev = tree[n - 1];
      if (prev && !prev.k && /^scripted_(effect|trigger)$/.test(prev.v))
        kind = prev.v;
      const key = kind + ":" + lc(x.k);
      if (!defs.has(key)) defs.set(key, []);
      const pri = Number(child(x, "id_override_priority")?.v);
      defs.get(key).push({
        kind,
        name: x.k,
        i: f.i,
        path: f.path,
        line: x.line,
        node: x,
        priority: Number.isFinite(pri) ? pri : 0,
      });
    }
  }
  const winners = new Map();
  for (const [key, list] of defs) {
    if (list[0].kind === "on_action") continue;
    let w = list[list.length - 1];
    if (list[0].kind === "event")
      for (const x of list) if (x.priority > w.priority) w = x;
    winners.set(key, w);
  }
  return { defs, winners, files: read };
}
// The definition that takes effect, or for on_actions all of them.
function lookup(idx, kind, name) {
  const key = kind + ":" + lc(name);
  if (kind === "on_action") return idx.defs.get(key) || [];
  const w = idx.winners.get(key);
  return w ? [w] : [];
}

// Time in days of a trigger_event or delay block; null when it fires at once.
function delay(n) {
  let total = null;
  for (const [k, mult] of [
    ["days", 1],
    ["weeks", 7],
    ["months", 30],
    ["years", 365],
  ]) {
    const x = child(n, k);
    if (!x) continue;
    // `days = { 5 10 }` is a random range: the shortest delay counts.
    const v = block(x)
      ? Math.min(...x.v.map((y) => Number(y.v)).filter(Number.isFinite))
      : Number(x.v);
    if (Number.isFinite(v)) total = (total || 0) + v * mult;
    else total = total ?? 0;
  }
  return total;
}

// Walk one object: global iterators (with nesting depth) and links to other
// script objects (events, on_actions, scripted effects).
function analyse(node, calls) {
  const iters = [],
    refs = [];
  (function walk(list, depth, within) {
    for (const n of list) {
      const k = lc(n.k);
      const m = ITER.exec(k);
      if (m && GLOBAL[m[2]] && block(n)) {
        const it = { name: n.k, list: m[2], mode: m[1], line: n.line, depth };
        iters.push(it);
        narrower(n, it);
        ifLimit(n, it);
        walk(n.v, depth + 1, it);
        continue;
      }
      if (k === "trigger_event") {
        if (!block(n))
          refs.push({ kind: "event", name: n.v, days: null, line: n.line });
        else {
          const id = child(n, "id"),
            on = child(n, "on_action");
          if (id)
            refs.push({
              kind: "event",
              name: id.v,
              days: delay(n),
              line: n.line,
            });
          if (on)
            refs.push({
              kind: "on_action",
              name: on.v,
              days: delay(n),
              line: n.line,
            });
        }
        continue;
      }
      if (
        k &&
        calls.has(k) &&
        !n.op.includes("!") &&
        (n.v !== "no" || block(n))
      )
        refs.push({ kind: calls.get(k), name: n.k, line: n.line });
      if (block(n)) walk(n.v, depth, within);
    }
  })(block(node) ? node.v : [], 1, null);
  return { iters, refs };
}
function narrower(n, it) {
  if (it.list !== "living_character") return;
  const limit = child(n, "limit");
  if (!block(limit)) return;
  const parts = limit.v.map((x) => lc(x.k) + " " + x.op + " " + lc(x.v));
  const hit = parts.find((x) => NARROW[x]);
  if (!hit) return;
  it.narrow = {
    to: it.mode + "_" + NARROW[hit],
    trigger: hit,
    only: parts.length === 1,
  };
}
// Only every_ keeps its meaning when an `if` moves into its limit: random_ and
// ordered_ would pick from a different set.
function ifLimit(n, it) {
  if (it.mode !== "every") return;
  const body = n.v.filter((x) => lc(x.k) !== "limit");
  if (body.length === 1 && lc(body[0].k) === "if" && child(body[0], "limit"))
    it.ifLimit = { line: body[0].line };
}
// Links listed in an on_action definition.
function onActionRefs(node) {
  const refs = [];
  for (const x of block(node) ? node.v : []) {
    const k = lc(x.k);
    if (!block(x)) continue;
    if (k === "events" || k === "first_valid")
      for (const y of x.v)
        if (!y.k)
          refs.push({ kind: "event", name: y.v, line: y.line, hook: true });
    if (k === "random_events")
      for (const y of x.v)
        if (/^\d+$/.test(y.k) && y.v !== "0" && !block(y))
          refs.push({ kind: "event", name: y.v, line: y.line, hook: true });
    if (k === "on_actions" || k === "first_valid_on_action")
      for (const y of x.v)
        if (!y.k) refs.push({ kind: "on_action", name: y.v, line: y.line });
    if (k === "random_on_actions" || k === "random_on_action")
      for (const y of x.v)
        if (/^\d+$/.test(y.k) && !block(y))
          refs.push({ kind: "on_action", name: y.v, line: y.line });
  }
  return refs;
}

const strengthOf = (score) =>
  score >= 2 ? "Strong" : score >= 0.5 ? "Moderate" : "Weak";

// mods: scan mods in load order. session: latest Crash Diagnostics result.
function patterns(mods, session) {
  const notes = [],
    idx = index(mods, notes),
    // Scripted effects and triggers are called by name: `name = yes` or a block.
    calls = new Map(
      [...idx.winners.values()]
        .filter((d) => /^scripted_(effect|trigger)$/.test(d.kind))
        .map((d) => [lc(d.name), d.kind]),
    ),
    memo = new Map(),
    info = (d) => {
      const key = d.kind + ":" + lc(d.name) + ":" + d.i + ":" + d.line;
      if (!memo.has(key)) {
        const a = analyse(d.node, calls);
        if (d.kind === "on_action") a.refs.push(...onActionRefs(d.node));
        a.guard = d.kind === "event" && !!child(d.node, "trigger");
        memo.set(key, a);
      }
      return memo.get(key);
    },
    hits = [],
    where = (d) => ({
      mod: d.i,
      modName: mods[d.i]?.name || "Mod " + d.i,
      file: d.path,
      object: { kind: d.kind, name: d.name },
    });

  // Every object that takes effect: winners plus every on_action definition.
  const live = [...idx.winners.values()];
  for (const [k, list] of idx.defs)
    if (k.startsWith("on_action:")) live.push(...list);

  const perMod = new Map(),
    bump = (i, k, n = 1) => {
      if (!perMod.has(i))
        perMod.set(i, {
          mod: i,
          name: mods[i]?.name || "Mod " + i,
          "global-iterator": 0,
          "iterator-in-pulse": 0,
          "narrower-iterator": 0,
          "if-limit-in-iterator": 0,
          "self-refire": 0,
          "runtime-error": 0,
          hooks: 0,
        });
      perMod.get(i)[k] += n;
    };

  for (const d of live) {
    const a = info(d);
    for (const it of a.iters) {
      const unbounded = UNBOUNDED.has(it.list);
      hits.push({
        rule: "global-iterator",
        strength: it.depth > 1 ? "Strong" : unbounded ? "Moderate" : "Weak",
        source: SRC.iterators,
        ...where(d),
        line: it.line,
        title: it.name + (it.depth > 1 ? " inside another global loop" : ""),
        detail:
          "Walks " +
          GLOBAL[it.list] +
          (it.depth > 1
            ? " once for each character of the outer loop (cost grows with the square of the population)."
            : "."),
        nested: it.depth,
      });
      bump(d.i, "global-iterator");
      if (it.narrow) {
        hits.push({
          rule: "narrower-iterator",
          strength: it.narrow.only ? "Strong" : "Moderate",
          source: SRC.ideas + " ; " + SRC.iterators,
          ...where(d),
          line: it.line,
          title: it.name + " → " + it.narrow.to,
          detail:
            "The limit " +
            (it.narrow.only ? "is only " : "includes ") +
            "`" +
            it.narrow.trigger +
            "`. " +
            it.narrow.to +
            " walks a much shorter list" +
            (it.narrow.only ? "." : "; keep the rest of the limit."),
          suggestion: it.narrow.to,
        });
        bump(d.i, "narrower-iterator");
      }
      if (it.ifLimit) {
        hits.push({
          rule: "if-limit-in-iterator",
          strength: "Moderate",
          source: SRC.ideas,
          ...where(d),
          line: it.line,
          title: it.name + " whose whole body is one if",
          detail:
            "The if on line " +
            it.ifLimit.line +
            " can move into the loop's limit, so the game skips characters before it opens the body.",
        });
        bump(d.i, "if-limit-in-iterator");
      }
    }
    // Self-refire: an event that triggers itself within 30 days, directly or
    // through a scripted effect it calls.
    if (d.kind === "event") {
      const own = lc(d.name);
      const via = [];
      for (const r of a.refs) {
        if (r.kind === "event" && lc(r.name) === own) via.push([r, null]);
        if (r.kind === "scripted_effect")
          for (const e of lookup(idx, "scripted_effect", r.name))
            for (const r2 of info(e).refs)
              if (r2.kind === "event" && lc(r2.name) === own) via.push([r2, e]);
      }
      const fast = via.filter(([r]) => (r.days ?? 0) <= 30);
      if (fast.length) {
        const [r, e] = fast[0];
        hits.push({
          rule: "self-refire",
          strength: a.guard ? "Moderate" : "Strong",
          source: SRC.events,
          ...where(d),
          line: r.line,
          title: d.name + " triggers itself every " + (r.days ?? 0) + " days",
          detail:
            (e ? "Through scripted effect " + e.name + ". " : "") +
            "A polling loop: the event runs again and again for as long as the chain lasts" +
            (a.guard
              ? " (it has a trigger that can stop it)."
              : ", with no trigger to stop it."),
          days: r.days ?? 0,
        });
        bump(d.i, "self-refire");
      }
    }
  }

  // Pulse reachability and hook counts.
  const pulses = [];
  for (const [pulse, freq] of Object.entries(PULSES)) {
    const roots = lookup(idx, "on_action", pulse);
    const hooks = new Map();
    for (const d of roots)
      for (const r of onActionRefs(d.node))
        if (r.hook) hooks.set(d.i, (hooks.get(d.i) || 0) + 1);
    for (const [i, n] of hooks) bump(i, "hooks", n);
    if (roots.length)
      pulses.push({
        pulse,
        perYear: freq.perYear,
        who: freq.who,
        hooks: [...hooks]
          .map(([i, n]) => ({ mod: i, name: mods[i]?.name, count: n }))
          .sort((a, b) => b.count - a.count),
      });
    const seen = new Set();
    let queue = roots.map((d) => ({
      d,
      chain: [],
      guarded: !!child(d.node, "trigger"),
    }));
    for (let step = 0; step <= DEPTH && queue.length; step++) {
      const next = [];
      for (const q of queue) {
        const key =
          q.d.kind + ":" + lc(q.d.name) + ":" + q.d.i + ":" + q.d.line;
        if (seen.has(key)) continue;
        seen.add(key);
        const a = info(q.d),
          guarded = q.guarded || a.guard;
        for (const it of a.iters) {
          const score =
            freq.perYear *
            (freq.who === "playable" ? 1 : 3) *
            it.depth ** 2 *
            (guarded ? 0.5 : 1);
          hits.push({
            rule: "iterator-in-pulse",
            strength: strengthOf(score),
            source: SRC.onAction,
            ...where(q.d),
            line: it.line,
            title: it.name + " reached from " + pulse,
            detail:
              "Runs for " +
              (freq.who === "playable"
                ? "each playable character"
                : "each character") +
              " " +
              (freq.perYear >= 1
                ? freq.perYear + " times a year"
                : "every " + Math.round(1 / freq.perYear) + " years") +
              ", and each run walks " +
              GLOBAL[it.list] +
              (it.depth > 1 ? " inside another global loop" : "") +
              ". " +
              (guarded
                ? "A trigger on the way can stop it early."
                : "Nothing on the way stops it early (unguarded).") +
              " Path: " +
              [...q.chain, q.d.name].join(" → "),
            pulse,
            chain: [...q.chain, q.d.name],
            guarded,
            score: Math.round(score * 100) / 100,
          });
          bump(q.d.i, "iterator-in-pulse");
        }
        if (step === DEPTH) continue;
        for (const r of a.refs)
          for (const d of lookup(idx, r.kind, r.name))
            next.push({ d, chain: [...q.chain, q.d.name], guarded });
      }
      queue = next;
    }
  }

  // Runtime errors that name a script file: the Optimise "Repeated log errors"
  // groups, limited to error.log lines with a script path.
  const owners = new Map();
  for (const d of live) owners.set(d.path, d.i);
  for (const g of session?.groups || []) {
    if (!/error\.log$/i.test(g.first?.file || "")) continue;
    const m =
      /\b((?:events|common)\/[\w./-]+?\.txt)\b(?::|\s+line:?\s*)?(\d+)?/i.exec(
        g.key,
      );
    if (!m) continue;
    const path = lc(m[1]),
      i = owners.get(path);
    hits.push({
      rule: "runtime-error",
      strength:
        g.count >= 1000 ? "Strong" : g.count >= 25 ? "Moderate" : "Weak",
      source: "error.log",
      mod: i ?? null,
      modName: i == null ? "Game or unknown" : mods[i]?.name,
      file: path,
      line: m[2] ? Number(m[2]) : null,
      object: null,
      title: "×" + g.count.toLocaleString("en") + " script error in " + path,
      detail: String(g.key).slice(0, 240),
      count: g.count,
    });
    if (i != null) bump(i, "runtime-error");
  }

  // Game rules that look like they change population. Report the names found;
  // nothing is guessed about what each option does.
  const rules = [];
  for (const d of idx.winners.values())
    if (
      d.kind === "game_rule" &&
      /popul|fertil|birth|death|lifespan|life_expect|character_(?:cap|limit|density)|cull/i.test(
        d.name,
      )
    )
      rules.push({
        name: d.name,
        mod: d.i,
        modName: mods[d.i]?.name,
        file: d.path,
        line: d.line,
        options: d.node.v
          .filter(
            (x) => block(x) && x.k && !/^(categories|default|flag)$/i.test(x.k),
          )
          .map((x) => x.k)
          .slice(0, 12),
        default: String(child(d.node, "default")?.v ?? ""),
      });

  const order = {
    "iterator-in-pulse": 0,
    "self-refire": 1,
    "runtime-error": 2,
    "narrower-iterator": 3,
    "if-limit-in-iterator": 4,
    "global-iterator": 5,
  };
  const str = { Strong: 0, Moderate: 1, Weak: 2 };
  hits.sort(
    (a, b) =>
      order[a.rule] - order[b.rule] ||
      str[a.strength] - str[b.strength] ||
      (b.score || 0) - (a.score || 0) ||
      String(a.file).localeCompare(String(b.file)) ||
      (a.line || 0) - (b.line || 0),
  );
  return {
    hits,
    perMod: [...perMod.values()].sort(
      (a, b) =>
        b["iterator-in-pulse"] - a["iterator-in-pulse"] ||
        b["global-iterator"] - a["global-iterator"],
    ),
    pulses,
    rules,
    files: idx.files,
    objects: idx.winners.size,
    notes,
    index: idx,
  };
}

module.exports = {
  patterns,
  index,
  lookup,
  files,
  GLOBAL,
  NARROW,
  PULSES,
  SRC,
};
