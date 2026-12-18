// RimWorld: when several mods redefine the same Def, the last one loaded wins
// whole and the others' edits are lost. The patch re-applies each mod's field
// changes (relative to the Core/DLC definition) with conditional XML patch
// operations that do nothing unless every mod involved is active.
const fs = require("fs"),
  p = require("path");
const { XMLBuilder } = require("fast-xml-parser");
const { xml, many } = require("../formats");
const { lower } = require("../discovery");
const { walk, resolveCase, xmlEsc, rel } = require("./util");

const builder = new XMLBuilder({
  ignoreAttributes: false,
  attributeNamePrefix: "@",
  format: true,
  indentBy: "  ",
  processEntities: false,
  suppressEmptyNode: false,
});
// Fields of one Def. Attributes (ParentName, Abstract, Name) are kept apart:
// a patch cannot safely change inheritance, so differing attributes are Report only.
function fields(file, type, name) {
  let root = xml(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  let hits = many(root.Defs?.[type]).filter((x) => x?.defName === name);
  if (hits.length !== 1)
    throw Error(
      (hits.length ? "Repeated" : "Missing") +
        " " +
        type +
        " " +
        name +
        " in " +
        file,
    );
  let map = new Map(),
    attrs = {};
  for (let [k, v] of Object.entries(hits[0])) {
    if (k.startsWith("@")) attrs[k] = v;
    else if (k !== "defName" && k !== "#text")
      map.set(k, {
        norm: JSON.stringify(v),
        text: builder.build({ [k]: v }).trim(),
        raw: v,
      });
  }
  return { map, attrs: JSON.stringify(Object.entries(attrs).sort()) };
}
// Every XPath and every Def name targeted by an enabled mod's XML patches.
// A bounded text read: if the budget runs out, nothing is offered as Safe.
function patchIndex(s) {
  let xpaths = [],
    texts = [],
    budget = 128 * 1048576;
  for (let m of s.mods) {
    if (m.enabled !== true || m.missing || !m.path) continue;
    let root = m.path;
    try {
      for (let [f, st] of walk(root)) {
        let r = lower(rel(root, f));
        if (!/(^|\/)patches\/.+\.xml$/.test(r)) continue;
        if ((budget -= st.size) < 0) return null;
        let t = fs.readFileSync(f, "utf8");
        texts.push(t);
        for (let x of t.matchAll(/<xpath>([\s\S]*?)<\/xpath>/g))
          xpaths.push(x[1]);
      }
    } catch {
      return null;
    }
  }
  return { xpaths, texts };
}
function candidate(f, s, index) {
  let key = String(f.title).replace(/^Competing /, ""),
    m = key.match(/^def\/([^/]+)\/(.+)$/);
  if (!m) return { tier: "Report only", reason: "Not a Def conflict." };
  let [, type, name] = m;
  if (!/^[\w.-]+$/.test(name) || !/^\w+$/.test(type))
    return { tier: "Report only", reason: "Unusual Def name." };
  let rows = (f.details || []).filter((x) => s.mods[x.i]?.enabled === true);
  let base = rows.find((x) => s.mods[x.i].builtin),
    providers = rows
      .filter((x) => !s.mods[x.i].builtin)
      .sort((a, b) => (s.mods[a.i].pos || 0) - (s.mods[b.i].pos || 0));
  if (rows.filter((x) => s.mods[x.i].builtin).length > 1)
    return {
      tier: "Report only",
      reason: "Defined by more than one official package.",
    };
  if (new Set(providers.map((x) => x.i)).size !== providers.length)
    return {
      tier: "Report only",
      reason: "A mod defines this Def more than once.",
    };
  if (providers.length < 2)
    return { tier: "Report only", reason: "Fewer than two mods redefine it." };
  if (!index)
    return {
      tier: "Report only",
      reason: "Too many XML patches to check safely.",
    };
  let word = new RegExp(
    "(^|[^\\w])" + name.replace(/\./g, "\\.") + "([^\\w]|$)",
  );
  if (index.texts.some((t) => word.test(t)))
    return {
      tier: "Report only",
      reason:
        "Another mod's XML patch targets this Def. The combined result cannot be predicted.",
    };
  return { type, name, base, providers };
}
function load(s, row, type, name) {
  let m = s.mods[row.i],
    file = resolveCase(m.path, row.file);
  return { file, ...fields(file, type, name) };
}
const xpath = (type, name) => `Defs/${type}[defName="${name}"]`;
// Operations that bring every copy of the Def to the merged result.
function operations(op, resolved, loaded) {
  let want = new Map(resolved.map((x) => [x.key, x.value])),
    keys = new Set([...want.keys()]);
  for (let l of loaded) for (let k of l.map.keys()) keys.add(k);
  let list = [];
  for (let k of keys) {
    let v = want.get(k);
    // Skip fields every copy already agrees on.
    if (loaded.every((l) => (l.map.get(k)?.norm ?? null) === (v?.norm ?? null)))
      continue;
    list.push(
      `<li Class="PatchOperationRemove">\n  <success>Always</success>\n  <xpath>${text(xpath(op.type, op.name) + "/" + k)}</xpath>\n</li>`,
    );
    if (v)
      list.push(
        `<li Class="PatchOperationAdd">\n  <xpath>${text(xpath(op.type, op.name))}</xpath>\n  <value>\n${indent(v.text, 4)}\n  </value>\n</li>`,
      );
  }
  return list;
}
const text = (x) =>
  String(x)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
const decode = (x) =>
  String(x)
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&");
const indent = (t, n) => t.replace(/^/gm, " ".repeat(n));
// Nest one FindMod per mod so the block runs only when all of them are active.
function wrap(names, inner) {
  let body = `<match Class="PatchOperationSequence">\n  <operations>\n${indent(inner.join("\n"), 4)}\n  </operations>\n</match>`;
  for (let n of [...names].reverse())
    body = `<match Class="PatchOperationFindMod">\n  <mods>\n    <li>${xmlEsc(n)}</li>\n  </mods>\n${indent(body, 2)}\n</match>`;
  return body
    .replace(/^<match /, "<Operation ")
    .replace(/<\/match>$/, "</Operation>");
}
function file(blocks) {
  return (
    '<?xml version="1.0" encoding="utf-8"?>\n<!-- Generated by ModScope Patch Builder. Each block applies only when every mod it names is active. Remove this mod to undo. -->\n<Patch>\n' +
    blocks.map((b) => indent(b, 2)).join("\n") +
    "\n</Patch>\n"
  );
}
// Apply the generated operations to parsed copies of the Def, for verification.
function simulate(text, type, name, nodes, active) {
  let root = xml(text),
    out = nodes.map((n) => new Map([...n].map(([k, v]) => [k, v.norm])));
  function run(op) {
    let cls = op["@Class"];
    if (cls === "PatchOperationFindMod") {
      if (many(op.mods?.li).every((n) => active.includes(decode(n))))
        run(op.match);
      return;
    }
    if (cls === "PatchOperationSequence")
      return many(op.operations?.li).forEach(run);
    let path = decode(op.xpath),
      at = xpath(type, name);
    if (cls === "PatchOperationRemove" && path.startsWith(at + "/")) {
      for (let n of out) n.delete(path.slice(at.length + 1));
      return;
    }
    if (cls === "PatchOperationAdd" && path === at) {
      for (let [k, v] of Object.entries(op.value))
        for (let n of out) n.set(k, JSON.stringify(v));
      return;
    }
    throw Error("Unexpected operation " + cls + " " + path);
  }
  many(root.Patch?.Operation).forEach(run);
  return out;
}
function about(meta) {
  return (
    '<?xml version="1.0" encoding="utf-8"?>\n<ModMetaData>\n' +
    `  <name>${xmlEsc(meta.title)}</name>\n  <author>ModScope</author>\n  <packageId>${meta.packageId}</packageId>\n` +
    (meta.minor
      ? `  <supportedVersions>\n    <li>${xmlEsc(meta.minor)}</li>\n  </supportedVersions>\n`
      : "") +
    `  <description>${xmlEsc(meta.description)}</description>\n` +
    `  <loadAfter>\n${meta.after.map((x) => "    <li>" + xmlEsc(x) + "</li>").join("\n")}\n  </loadAfter>\n</ModMetaData>\n`
  );
}
module.exports = {
  fields,
  patchIndex,
  candidate,
  load,
  operations,
  wrap,
  file,
  simulate,
  about,
  xpath,
};
