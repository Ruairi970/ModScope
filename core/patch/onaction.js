// CK3 on_action hooks. The game keeps every definition of an on_action name and
// fires all of their `events` and `on_actions` lists; only the first `trigger`
// and `effect` count [tiger data/on_actions.rs]. Two mods that add hooks to the
// same vanilla on_action in the same file lose one mod's hooks, because only the
// last copy of the file loads. When they only added plain list entries, the
// combined block is what the game would run had they used separate files.
//
// Fail closed: a block is only combined when every field other than plain
// `events`/`on_actions` lists is identical in every copy (and the game's), the
// lists hold bare names only (no delay or weight), and nobody removed an entry
// the game's copy has.
const LIST = new Set(["events", "on_actions"]);
const BARE = /^[A-Za-z0-9_.:@-]+$/;

// Split one on_action statement into its lists and its other fields.
function shape(statements, value) {
  let top = statements(value.text);
  if (top.length !== 1 || !top[0].block || top[0].op !== "=") return null;
  let t = value.text,
    inner = statements(t, ...top[0].inner),
    lists = { events: [], on_actions: [] },
    other = [],
    dup = false;
  for (let f of inner) {
    let fk = f.key.toLowerCase();
    if (LIST.has(fk) && f.block && f.op === "=") {
      let items = t
        .slice(f.inner[0], f.inner[1])
        .replace(/#[^\n]*/g, " ")
        .split(/\s+/)
        .filter(Boolean);
      if (items.every((x) => BARE.test(x))) {
        for (let x of items)
          if (lists[fk].includes(x)) dup = true;
          else lists[fk].push(x);
        continue;
      }
    }
    other.push({ norm: f.norm, text: t.slice(f.start, f.end) });
  }
  return { key: top[0].key, lists, other, dup };
}
const sameOther = (a, b) =>
  a.other.length === b.other.length &&
  a.other.every((x, i) => x.norm === b.other[i].norm);

// entry: a merge() entry for one key. base: the game's value or null.
// rows: [{ mod, v }] every provider's value for this key, in load order.
// Returns a { norm, text } combined value, or null when it is not provably safe.
function combine(statements, entry, rows) {
  let have = rows.filter((r) => r.v);
  if (!entry.base || have.length < 2 || have.length !== rows.length)
    return null;
  let b = shape(statements, entry.base),
    copies = have.map((r) => shape(statements, r.v));
  // A repeated entry fires twice; combining would change how often.
  if (!b || b.dup || copies.some((c) => !c || c.dup || !sameOther(c, b)))
    return null;
  for (let c of copies)
    for (let k of LIST)
      if (b.lists[k].some((x) => !c.lists[k].includes(x))) return null;
  let lists = {
    events: [...b.lists.events],
    on_actions: [...b.lists.on_actions],
  };
  for (let c of copies)
    for (let k of LIST)
      for (let x of c.lists[k]) if (!lists[k].includes(x)) lists[k].push(x);
  let body = [
    ...b.other.map((x) => x.text),
    ...[...LIST]
      .filter((k) => lists[k].length)
      .map((k) => k + " = {\n\t\t" + lists[k].join("\n\t\t") + "\n\t}"),
  ];
  let text = b.key + " = {\n\t" + body.join("\n\t") + "\n}";
  let parsed = statements(text);
  if (parsed.length !== 1) return null;
  return { norm: parsed[0].norm, text, lists };
}
// Every hook a provider adds is present in the written block.
function covers(statements, written, value) {
  let w = shape(statements, written),
    v = shape(statements, value);
  if (!w || !v) return false;
  return [...LIST].every((k) =>
    v.lists[k].every((x) => w.lists[k].includes(x)),
  );
}
module.exports = { combine, covers, shape };
