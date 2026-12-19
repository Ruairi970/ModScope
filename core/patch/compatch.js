// Compatibility-patch authority. A compatch (or submod) that loads after a mod
// and ships the same file has already decided how that file should look: its
// removals and emptied files are deliberate. Merging the earlier mod's copy back
// in would undo the compatch (live test: an LoV and AGOT compatch empties a
// triggers file and a plain merge restored all 10 triggers).
//
// Rule: provider P supersedes an earlier provider A of the same file when
//   - P declares A as a requirement in its metadata (strong), or
//   - P's name marks it as a compatibility mod and names A, in words or by
//     A's initials (moderate).
// A superseded copy is left out of the merge. Following P is what the game does
// today when P loads last, so this never changes behaviour that P decided.
const COMPAT = /compat|patch|\bfix(es)?\b|submod|integration/i;
const STOP = new Set(
  "the and for with mod mods of a an to in on by ck3 crusader kings iii patch compat compatch compatibility fix fixes submod version edition".split(
    " ",
  ),
);
const words = (x) =>
  String(x || "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 2 && !STOP.has(w));
// "A Game of Thrones" -> "agot", "Legacy of Valyria" -> "lov".
function initials(name) {
  let parts = String(name || "")
    .replace(/\(.*?\)|\[.*?\]/g, " ")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
  return parts.length > 1
    ? parts
        .map((w) => w[0])
        .join("")
        .toLowerCase()
    : "";
}
// parents: mods A itself requires. Words A shares with its parents (an
// "AGOT ..." submod's "agot") name the parent, not A, so siblings such as
// "AGOT Submod A" and "AGOT Submod B" do not name each other.
function names(p, a, parents = []) {
  let own = new Set(words(p.name)),
    tokens = String(p.name || "")
      .toLowerCase()
      .split(/[^a-z0-9]+/);
  let ini = initials(a.name);
  if (ini.length >= 3 && tokens.includes(ini)) return true;
  let inherited = new Set(
    parents.flatMap((x) => [...words(x?.name), initials(x?.name)]),
  );
  let theirs = words(a.name).filter((w) => !inherited.has(w));
  // Every distinctive word of a short name, or two of a long one.
  let hit = theirs.filter((w) => own.has(w)).length;
  return theirs.length > 0 && hit >= Math.min(2, theirs.length);
}
// Why mod index pi supersedes mod index ai, or null.
function basis(mods, pi, ai) {
  let P = mods[pi],
    A = mods[ai];
  if (!P || !A || !(P.pos > A.pos)) return null;
  if ((P.needs || []).includes(ai))
    return {
      strength: "Strong",
      why: P.name + " lists " + A.name + " as a requirement",
    };
  if (
    COMPAT.test(P.name || "") &&
    names(
      P,
      A,
      (A.needs || []).map((i) => mods[i]),
    )
  )
    return {
      strength: "Moderate",
      why: P.name + " is named as a compatibility patch for " + A.name,
    };
  return null;
}
// rows: providers of one file in load order, each with a mod index `i`.
// Returns the rows to merge and the ones left out with the reason.
function supersede(mods, rows) {
  let keep = [],
    dropped = [];
  for (let [n, r] of rows.entries()) {
    let by = null;
    for (let later of rows.slice(n + 1)) {
      let b = basis(mods, later.i, r.i);
      if (b) by = { ...b, i: later.i };
    }
    if (by) dropped.push({ row: r, by });
    else keep.push(r);
  }
  return { keep, dropped };
}
const looksCompat = (m) => COMPAT.test(m?.name || "");
module.exports = { supersede, basis, initials, looksCompat, COMPAT };
