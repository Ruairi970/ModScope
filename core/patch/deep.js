// Recursive three-way merge inside one CK3 script definition.
//
// Two mods that each change a different field of the same trait, building or
// event lose one mod's change, because the game keeps one whole definition
// (last wins, tiger db.rs). When the mods changed different nested fields
// relative to a common original (the game's copy, or a parent mod both
// require), the merged definition keeps both changes.
//
// Fail closed. A block is merged field by field only when it is provably a map:
//   - every child has a key (no bare list values such as `{ a b c }`),
//   - every key occurs once, or every repeat is a block with a unique `name`
//     (event options, `option = { name = x.1.a }`), and
//   - no if/else_if/else chain (their meaning depends on order).
// Anything else is compared whole: one change is taken, two different changes
// are a conflict. Removals and combined effects are kept but flagged, so the
// operation is never Safe for them.
//
// Text is never re-serialised: the result is the frame provider's own text with
// whole statements from other providers spliced in verbatim, then parsed back
// and compared with the planned token stream.
const TOKEN =
  /#[^\n]*|"(?:\\.|[^"\\])*"|[{}]|[!?<>]?=|[<>]|[^\s#{}"=<>!?]+|[!?]/g;
const OP = /^(?:[!?<>]?=|[<>])$/;
const TAGGED = /^(rgb|hsv|hsv360|hsv360d|list)$/i;
const CHAIN = new Set([
  "if",
  "else_if",
  "else",
  "trigger_if",
  "trigger_else_if",
  "trigger_else",
]);
// Blocks whose children run in order: combining two mods' additions here can
// change the order effects run in.
const EFFECT =
  /^(effect|immediate|after|hidden_effect|option|on_[a-z0-9_]+|[a-z0-9_]+_effect|every_[a-z0-9_]+|random_[a-z0-9_]+|ordered_[a-z0-9_]+|while|switch)$/i;

function tokens(text, from = 0, to = text.length) {
  let out = [];
  TOKEN.lastIndex = from;
  for (let m; (m = TOKEN.exec(text)) && m.index < to;) {
    if (m[0][0] !== "#") out.push([m[0], m.index, m.index + m[0].length]);
    if (out.length > 600000) throw Error("Script token limit");
  }
  return out;
}
const unq = (k) => k.replace(/^"|"$/g, "");
// Parse script into items with exact spans. Never guesses: a stray closing
// brace or a key without a value throws.
function tree(text, from = 0, to = text.length) {
  let toks = tokens(text, from, to),
    i = 0;
  const norm = (a, b) =>
    toks
      .slice(a, b)
      .map((t) => t[0])
      .join(" ");
  function block(depth) {
    if (depth > 100) throw Error("Nesting limit");
    let items = [];
    while (i < toks.length && toks[i][0] !== "}") items.push(item(depth));
    return items;
  }
  function close(depth, open) {
    let children = block(depth + 1);
    if (i >= toks.length) throw Error("Unclosed block near offset " + open[1]);
    let end = toks[i++];
    return { children, inner: [open[2], end[1]], end: end[2] };
  }
  function item(depth) {
    let a = i,
      t = toks[i++];
    if (t[0] === "{") {
      let c = close(depth, t);
      return {
        key: null,
        op: null,
        block: true,
        children: c.children,
        inner: c.inner,
        start: t[1],
        end: c.end,
        norm: norm(a, i),
        src: text,
      };
    }
    if (OP.test(t[0])) throw Error("Operator without a key near " + t[1]);
    if (i < toks.length && OP.test(toks[i][0])) {
      let op = toks[i++][0],
        v = toks[i++];
      if (!v || v[0] === "}" || OP.test(v[0]))
        throw Error("Missing value for " + t[0] + " near " + t[1]);
      let x = {
        key: unq(t[0]),
        raw: t[0],
        op,
        block: false,
        start: t[1],
        end: v[2],
        src: text,
      };
      if (v[0] === "{") {
        let c = close(depth, v);
        Object.assign(x, {
          block: true,
          children: c.children,
          inner: c.inner,
          end: c.end,
        });
      } else if (TAGGED.test(v[0]) && toks[i]?.[0] === "{") {
        // color = rgb { 1 2 3 }: one value.
        let c = close(depth, toks[i++]);
        x.end = c.end;
        x.tagged = true;
      }
      x.norm = norm(a, i);
      return x;
    }
    return {
      key: null,
      op: null,
      block: false,
      start: t[1],
      end: t[2],
      norm: t[0],
      src: text,
    };
  }
  let items = block(0);
  if (i < toks.length)
    throw Error("Unexpected closing brace near " + toks[i][1]);
  return items;
}
const text = (x) => x.src.slice(x.start, x.end);
// Child identities of a block, or null when the block is not a plain map.
// `named`: keys repeated in any copy, identified by their `name` field in all.
function repeats(x) {
  let count = new Map(),
    out = new Set();
  for (let c of x?.children || [])
    if (c.key != null) count.set(c.key, (count.get(c.key) || 0) + 1);
  for (let [k, n] of count) if (n > 1) out.add(k);
  return out;
}
function ids(x, named = repeats(x)) {
  if (!x?.block || x.tagged) return null;
  let out = new Map();
  for (let c of x.children) {
    if (c.key == null) return null;
    if (CHAIN.has(c.key.toLowerCase())) return null;
  }
  for (let c of x.children) {
    let id = c.key;
    if (named.has(c.key)) {
      if (!c.block) return null;
      let names = c.children.filter((y) => y.key === "name" && !y.block);
      if (names.length !== 1) return null;
      id = c.key + "#" + names[0].norm.split(" ").at(-1);
    }
    if (out.has(id)) return null;
    out.set(id, c);
  }
  return out;
}
const GONE = "\u0000removed";
// Merge one item. base: item or null. rows: [{ mod, x }] in load order, where x
// is the provider's item or null (removed, when base exists).
// Returns { ok, node, changes, notes } or { ok: false, reason, path }.
function mergeItem(path, base, rows, ctx) {
  let changed = base
    ? rows.filter((r) => (r.x?.norm ?? GONE) !== base.norm)
    : rows.filter((r) => r.x);
  let groups = new Map();
  for (let r of changed) {
    let n = r.x?.norm ?? GONE;
    if (!groups.has(n)) groups.set(n, []);
    groups.get(n).push(r);
  }
  if (!groups.size) return { ok: true, node: { copy: base }, changes: [] };
  if (groups.size === 1) {
    let [n, g] = [...groups][0];
    let mods = g.map((r) => r.mod);
    if (n === GONE)
      return {
        ok: true,
        node: { remove: true },
        changes: [{ path, mods, kind: "removed" }],
        notes: [mods.join(", ") + " removed " + path],
      };
    return {
      ok: true,
      node: { copy: g.at(-1).x, mod: g.at(-1).mod },
      changes: [{ path, mods, kind: base ? "changed" : "added" }],
    };
  }
  if (groups.has(GONE))
    return {
      ok: false,
      path,
      reason: "one mod removed " + path + ", another changed it",
    };
  if (!base)
    return { ok: false, path, reason: "mods added " + path + " differently" };
  let named = new Set(
    [base, ...rows.map((r) => r.x)].flatMap((x) => [...repeats(x)]),
  );
  let bm = ids(base, named),
    maps = changed.map((r) => ids(r.x, named));
  if (!bm || maps.some((m) => !m) || changed.some((r) => r.x.op !== base.op))
    return {
      ok: false,
      path,
      reason: base.block
        ? "mods changed " +
          path +
          " differently, and it is a list or an if/else chain, not a set of named fields"
        : "mods set " + path + " to different values",
    };
  return mergeBlock(path, base, bm, rows, ctx, named);
}
function mergeBlock(path, base, bm, rows, ctx, named) {
  let maps = rows.map((r) => ({ mod: r.mod, x: r.x, m: ids(r.x, named) }));
  if (maps.some((r) => !r.m))
    return {
      ok: false,
      path,
      reason: path + " is not a plain set of fields in every copy",
    };
  let effect = ctx.effect || EFFECT.test(base.key || "");
  let order = [],
    seen = new Set();
  for (let m of [bm, ...maps.map((r) => r.m)])
    for (let id of m.keys()) if (!seen.has(id)) (seen.add(id), order.push(id));
  let out = new Map(),
    changes = [],
    notes = [],
    from = new Set();
  for (let id of order) {
    let r = mergeItem(
      path + "." + id.replace(/#.*/, ""),
      bm.get(id) || null,
      maps.map((x) => ({ mod: x.mod, x: x.m.get(id) || null })),
      { effect },
    );
    if (!r.ok) return r;
    changes.push(...r.changes);
    notes.push(...(r.notes || []));
    for (let c of r.changes) for (let m of c.mods) from.add(m);
    if (!r.node.remove) out.set(id, r.node);
  }
  if (effect && from.size > 1)
    notes.push(
      "Effects in " +
        path +
        " combine changes from " +
        [...from].join(", ") +
        "; the order they run in follows the last mod, with the others' additions after their neighbours.",
    );
  // The frame is the last provider's copy: its order and formatting are kept.
  let frame = maps.at(-1);
  return {
    ok: true,
    node: { frame: frame.x, fm: frame.m, out, others: maps },
    changes,
    notes,
  };
}
const indentAt = (src, pos) => {
  let ls = src.lastIndexOf("\n", pos - 1) + 1;
  let m = src.slice(ls, pos).match(/^[ \t]*/);
  return m ? m[0] : "";
};
// Render a node to text and its expected token stream.
function render(node) {
  if (node.copy) return { text: text(node.copy), norm: node.copy.norm };
  let f = node.frame,
    src = f.src,
    edits = [],
    norms = [],
    fchildren = [...node.fm.entries()];
  const idOf = new Map(fchildren.map(([id, c]) => [c, id]));
  // Output order: frame order, then each other id after its predecessor in the
  // copy it came from.
  let list = fchildren.map(([id]) => id).filter((id) => node.out.has(id));
  for (let id of node.out.keys()) {
    if (node.fm.has(id)) continue;
    let src2 = node.others.find((o) => o.m.has(id));
    let keys = [...src2.m.keys()],
      k = keys.indexOf(id),
      at = -1;
    for (let j = k - 1; j >= 0 && at < 0; j--) at = list.indexOf(keys[j]);
    list.splice(at + 1, 0, id);
  }
  let first = f.children[0],
    indent = first ? indentAt(src, first.start) : indentAt(src, f.start) + "\t";
  // Frame children: keep, replace or delete.
  let prevEnd = f.inner[0];
  for (let c of f.children) {
    let id = idOf.get(c);
    if (!node.out.has(id)) edits.push([prevEnd, c.end, ""]);
    else {
      let n = node.out.get(id);
      if (n.copy?.norm !== c.norm) {
        let r = render(n);
        edits.push([c.start, c.end, r.text]);
      }
    }
    prevEnd = c.end;
  }
  // Inserted children go after the nearest earlier id that the frame has.
  for (let [n, id] of list.entries()) {
    if (node.fm.has(id)) continue;
    let pos = f.inner[0];
    for (let j = n - 1; j >= 0; j--)
      if (node.fm.has(list[j])) {
        pos = node.fm.get(list[j]).end;
        break;
      }
    edits.push([pos, pos, "\n" + indent + render(node.out.get(id)).text]);
  }
  for (let id of list) norms.push(render(node.out.get(id)).norm);
  // Apply from the end; at one position, a deletion before an insertion, and
  // insertions in list order.
  let body = src.slice(f.start, f.end),
    base = f.start;
  edits = edits.map((e, n) => [...e, n]);
  edits.sort((a, b) => b[0] - a[0] || b[1] - a[1] || b[3] - a[3]);
  for (let [a, b, t] of edits)
    body = body.slice(0, a - base) + t + body.slice(b - base);
  return {
    text: body,
    norm: [f.raw, f.op, "{", ...norms, "}"].join(" "),
  };
}
// Three-way merge of one top-level definition.
// base: text or null; rows: [{ mod, text }] in load order (all defined).
function merge3(baseText, rows) {
  let one = (t) => {
    let xs = tree(t);
    if (xs.length !== 1 || xs[0].key == null)
      throw Error("Expected one definition");
    return xs[0];
  };
  let base, items;
  try {
    base = baseText == null ? null : one(baseText);
    items = rows.map((r) => ({ mod: r.mod, x: one(r.text) }));
  } catch (e) {
    return { ok: false, reason: "could not read: " + e.message };
  }
  if (!base) {
    if (new Set(items.map((r) => r.x.norm)).size === 1)
      return {
        ok: true,
        value: { text: text(items.at(-1).x), norm: items.at(-1).x.norm },
        changes: [],
        notes: [],
      };
    return { ok: false, reason: "no common original to compare against" };
  }
  let r = mergeItem(base.key, base, items, { effect: false });
  if (!r.ok) return r;
  if (r.node.remove)
    return { ok: false, reason: "a mod removed the whole definition" };
  let out = render(r.node);
  // Parse back: the rendered text must give exactly the planned tokens.
  let back;
  try {
    back = tree(out.text);
  } catch (e) {
    return { ok: false, reason: "merged text does not parse: " + e.message };
  }
  if (back.length !== 1 || back[0].norm !== out.norm)
    return { ok: false, reason: "merged text did not parse back as planned" };
  let notes = r.notes || [];
  return {
    ok: true,
    value: { text: out.text, norm: out.norm },
    changes: r.changes,
    notes,
    // Removals and combined effects are kept, but the user confirms them.
    assisted: notes.length > 0,
  };
}
// Paths where `mine` differs from `base` that `written` does not carry.
function lost(baseText, mineText, writtenText) {
  let b = baseText == null ? null : tree(baseText)[0],
    m = tree(mineText)[0],
    w = writtenText == null ? null : tree(writtenText)[0];
  let out = [];
  (function walk(path, b, m, w) {
    if ((m?.norm ?? null) === (b?.norm ?? null)) return;
    if ((m?.norm ?? null) === (w?.norm ?? null)) return;
    let named = new Set([...repeats(b), ...repeats(m), ...repeats(w)]);
    let bm = b && ids(b, named),
      mm = m && ids(m, named),
      wm = w && ids(w, named);
    if (!b || !m || !w || !bm || !mm || !wm) return out.push(path);
    let all = new Set([...bm.keys(), ...mm.keys()]);
    for (let id of all)
      walk(
        path + "." + id.replace(/#.*/, ""),
        bm.get(id) || null,
        mm.get(id) || null,
        wm.get(id) || null,
      );
  })(m?.key || "", b, m, w);
  return out;
}
// Field-level differences between two copies of a definition, for review.
function describe(baseText, mineText) {
  let out = [];
  try {
    let b = baseText == null ? null : tree(baseText)[0],
      m = tree(mineText)[0];
    (function walk(path, b, m) {
      if ((b?.norm ?? null) === (m?.norm ?? null) || out.length > 40) return;
      let named = new Set([...repeats(b), ...repeats(m)]);
      let bm = b && ids(b, named),
        mm = m && ids(m, named);
      if (bm && mm && path.split(".").length < 6) {
        for (let id of new Set([...bm.keys(), ...mm.keys()]))
          walk(
            (path ? path + "." : "") + id.replace(/#/, " "),
            bm.get(id) || null,
            mm.get(id) || null,
          );
      } else
        out.push(
          (b ? (m ? "changed " : "removed ") : "added ") +
            (path || "whole definition"),
        );
    })("", b, m);
  } catch {}
  return out;
}
module.exports = { tree, ids, merge3, lost, describe, tokens, EFFECT };
