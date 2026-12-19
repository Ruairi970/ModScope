const { XMLParser, XMLValidator } = require("fast-xml-parser"),
  { lower, kv } = require("./discovery"),
  sha256 = require("./sha256");
function xml(t) {
  if (/<!DOCTYPE/i.test(t) || XMLValidator.validate(t) !== true)
    throw Error("Unsafe or invalid XML");
  return new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: "@",
    parseTagValue: false,
    processEntities: false,
  }).parse(t);
}
const TAGGED = /^(?:rgb|hsv|hsv360|hsv360d|hex|list)$/i;
const OPS = new Set(["=", "!=", "?=", "<=", ">=", "<", ">"]);
// Strip one leading and one trailing quote, as /^"|"$/g did.
const unquote = (x) => {
  if (x.charCodeAt(0) === 34) x = x.slice(1);
  return x.charCodeAt(x.length - 1) === 34 ? x.slice(0, -1) : x;
};
function script(t, limit = 200000) {
  const tokens = [],
    starts = [],
    re = /#[^\n]*|"(?:\\.|[^"\\])*"|[{}]|[!?<>]?=|[<>]|[^\s#{}"=<>!?]+|[!?]/g;
  for (let m; (m = re.exec(t));) {
    if (m[0].charCodeAt(0) === 35) continue;
    tokens.push(m[0]);
    starts.push(m.index);
    if (tokens.length > limit) throw Error("Script token limit");
  }
  let i = 0,
    line = 1,
    pos = 0;
  function parse(d) {
    if (d > 100) throw Error("Nesting limit");
    let out = [];
    while (i < tokens.length) {
      let start = starts[i],
        k = tokens[i++];
      if (k === "}" && d) return out;
      if (pos < start) {
        for (
          let nl;
          (nl = t.indexOf("\n", pos)) >= 0 && nl < start;
          pos = nl + 1
        )
          line++;
        pos = start;
      }
      let l = line,
        op = "",
        v = k;
      if (OPS.has(tokens[i])) {
        op = tokens[i++];
        v = tokens[i++];
        if (!v || v === "}") throw Error("Missing script value at " + l);
      } else k = "";
      // A tagged block (color = hsv { 0.1 0.2 0.3 }) is one value, as the
      // game, ck3-tiger and jomini read it. The tag is kept on the statement.
      let tag = "";
      if (op && v !== "{" && tokens[i] === "{" && TAGGED.test(v)) {
        tag = v;
        v = tokens[i++];
      }
      out.push({
        k: unquote(k),
        op,
        ...(tag && { tag }),
        v: v === "{" ? parse(d + 1) : unquote(v),
        line: l,
      });
    }
    if (d) throw Error("Unclosed block");
    return out;
  }
  return parse(0);
}
const many = (x) => (x == null ? [] : Array.isArray(x) ? x : [x]);
function ini(t) {
  let section = "",
    out = [];
  t.split(/\r?\n/).forEach((x, i) => {
    x = x.trim();
    if (x.startsWith("[")) section = x.slice(1, -1);
    else {
      let m = x.match(/^([+.!-]?)([^;#=][^=]*?)\s*=\s*(.*)$/);
      if (m)
        out.push({
          section,
          op: m[1],
          k: m[2],
          v: m[3].replace(/^"|"$/g, ""),
          line: i + 1,
        });
    }
  });
  return out;
}
function definitions(path, t, id) {
  let out = [],
    dir = path.split("/").slice(0, -1).join("/");
  function add(k, v, line, kind = "record") {
    if (!k) return;
    let val = JSON.stringify(v, (key, value) =>
      key === "line" && Array.isArray(v) ? undefined : value,
    );
    out.push({
      key: lower(k),
      val: sha256(val),
      sample: val.slice(0, 260),
      line,
      kind,
    });
  }
  if (id === "1158310" && /\.(txt|gui|yml)$/.test(path))
    return require("./ck3").definitions(path, t);
  // Other Paradox games: each top-level object in common/ and events/ script
  // files, keyed by its folder. Which copy the game uses is not modelled for
  // these games, so overlaps are reported for review only.
  if (
    /^(?:common|events)\/.+\.txt$/.test(path) &&
    require("./games").paradox(id)
  ) {
    for (let x of script(t)) {
      if (!x.k || x.k === "namespace" || x.k.startsWith("@")) continue;
      // Older games key events by type (country_event = { id = x.1 }).
      let id =
        path.startsWith("events/") && Array.isArray(x.v)
          ? x.v.find((y) => y.k === "id")?.v
          : null;
      if (typeof id === "string" && id) add("events/" + id, x.v, x.line);
      else add(dir + "/" + x.k, x.v, x.line);
    }
    return out;
  }
  if (id === "268500" && path.endsWith(".ini"))
    return require("./xcom").definitions(path, t);
  if (id === "294100" && path.endsWith(".xml"))
    return require("./rimworld").definitions(path, t);
  if (path.endsWith(".ini"))
    for (let x of ini(t))
      add(
        x.section + "/" + x.k,
        x.op + x.v,
        x.line,
        x.op ? "array" : "setting",
      );
  else if (path.endsWith(".xml")) {
    let root = xml(t);
    function walk(o, name, d) {
      if (!o || typeof o !== "object" || d > 50) return;
      if (o.defName || o["@id"] || o.xpath)
        add(name + "/" + (o.defName || o["@id"] || o.xpath), o);
      if (o["@ParentName"]) add(o["@ParentName"], "parent", null, "reference");
      if (o["@Name"]) add(name + "/" + o["@Name"], o);
      for (let [k, v] of Object.entries(o))
        many(v).forEach((x) => walk(x, k, d + 1));
    }
    walk(root, "", 0);
  } else if (path.endsWith(".csv"))
    for (let row of require("csv-parse/sync").parse(t, {
      skip_empty_lines: true,
    }))
      add(dir + "/" + row[0], row);
  else if (/\.(json|ya?ml|vdf)$/.test(path)) {
    let obj = path.endsWith(".json")
      ? JSON.parse(t)
      : path.endsWith(".vdf")
        ? kv(t)
        : require("yaml").parse(t, { maxAliasCount: 0 });
    for (let [k, v] of Object.entries(obj || {})) add(dir + "/" + k, v);
  } else if (id === "400750" && /\.(def|set|inc|ext|mi)$/.test(path)) {
    for (let m of t.matchAll(
      /^\s*\{(entity|weapon|vehicle|unit|vision|hearing)\s+"([^"]+)"([^{}\n]*)/gim,
    ))
      add(m[1] + "/" + m[2], m[0]);
  }
  return out;
}
module.exports = { xml, ini, script, many, definitions };
