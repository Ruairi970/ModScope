const { read } = require("./discovery"),
  { ini } = require("./formats");
function fields(file) {
  let text = read(file, 262144);
  if (/\.ini$/i.test(file))
    return new Map(ini(text).map((x) => [x.section + "." + x.k, x.op + x.v]));
  let a = new Map();
  function visit(x, key, depth) {
    if (depth > 50) throw Error("Too deep");
    if (x && typeof x === "object" && !Array.isArray(x))
      for (let [k, v] of Object.entries(x))
        visit(
          v,
          key + "/" + k.replaceAll("~", "~0").replaceAll("/", "~1"),
          depth + 1,
        );
    else a.set(key, JSON.stringify(x));
  }
  visit(JSON.parse(text), "", 0);
  return a;
}
function compare(base, left, right) {
  let [v, a, b] = [base, left, right].map(fields),
    out = [];
  for (let key of new Set([...v.keys(), ...a.keys(), ...b.keys()])) {
    let x = v.get(key),
      y = a.get(key),
      z = b.get(key);
    if (x === y && x === z) continue;
    out.push({
      key,
      base: x ?? "(absent)",
      left: y ?? "(absent)",
      right: z ?? "(absent)",
      change:
        y === z
          ? "Same edit"
          : x === y
            ? "Right only"
            : x === z
              ? "Left only"
              : "Divergent edits",
    });
  }
  return out;
}
module.exports = compare;
