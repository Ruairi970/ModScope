// Three-way merge of keyed values, shared by every game emitter.
// A value is { norm, text }: norm decides equality, text is what gets written.
// Rules (fail closed):
//   - every provider agrees, or only one provider changed a key from the base: Safe
//   - two providers made different changes, or a provider removed a key: Assisted
//   - without a base, a key absent from a provider means that provider never touched it,
//     unless `wholeFile` is set: then each provider's copy replaces every earlier copy
//     (CK3 same-path files), so a key that an earlier provider has and a later one
//     lacks was removed on purpose, and is treated as a removal
function merge(base, providers, { wholeFile = false } = {}) {
  let keys = [],
    seen = new Set();
  for (let m of [base, ...providers.map((x) => x.map)])
    for (let k of m?.keys() || [])
      if (!seen.has(k)) (seen.add(k), keys.push(k));
  let entries = [];
  for (let key of keys) {
    let b = base ? base.get(key) : undefined,
      rows = providers.map((x) => ({ mod: x.mod, v: x.map.get(key) }));
    // Without a base, absence is "not touched": only defined values compete.
    let changed = base
      ? rows.filter((x) => (x.v?.norm ?? null) !== (b?.norm ?? null))
      : rows.filter(
          (x, i) =>
            x.v || (wholeFile && rows.slice(0, i).some((y) => y.v)),
        );
    let groups = new Map();
    for (let x of changed) {
      let n = x.v?.norm ?? null;
      if (!groups.has(n)) groups.set(n, { value: x.v || null, mods: [] });
      groups.get(n).mods.push(x.mod);
    }
    let options = [...groups.values()],
      e = { key, base: b || null, options };
    if (!options.length)
      Object.assign(e, { state: "unchanged", value: b || null });
    else if (options.length === 1 && options[0].value)
      Object.assign(e, {
        state: changed.length > 1 ? "same" : "single",
        value: options[0].value,
      });
    else e.state = options.length === 1 ? "removal" : "conflict";
    entries.push(e);
  }
  return entries;
}
const open = (e) => e.state === "conflict" || e.state === "removal";
// Apply the user's choices. A choice is a provider mod id, "base" or "remove".
function resolve(entries, choices = {}) {
  let out = [];
  for (let e of entries) {
    if (!open(e)) {
      if (e.value) out.push({ key: e.key, value: e.value });
      continue;
    }
    let c = choices[e.key];
    if (c == null) throw Error("Choose a value for " + e.key);
    if (c === "remove") continue;
    let o =
      c === "base"
        ? { value: e.base }
        : e.options.find((o) => o.mods.includes(c));
    if (!o) throw Error("Unknown choice for " + e.key);
    if (!o.value) continue; // that mod removed it, and the user agreed
    let value = o.value;
    out.push({ key: e.key, value });
  }
  return out;
}
module.exports = { merge, resolve, open };
