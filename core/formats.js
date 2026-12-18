const { XMLParser, XMLValidator } = require("fast-xml-parser"),
  { lower, kv } = require("./discovery");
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
function script(t) {
  let a = [],
    i = 0;
  for (let m of t.matchAll(
    /#[^\n]*|"(?:\\.|[^"\\])*"|[{}]|[!?<>]?=|[<>]|[^\s#{}"=<>!?]+|[!?]/g,
  )) {
    if (m[0][0] !== "#") a.push([m[0], m.index]);
    if (a.length > 200000) throw Error("Script token limit");
  }
  let line = 1,
    pos = 0;
  function parse(d) {
    if (d > 100) throw Error("Nesting limit");
    let out = [];
    while (i < a.length) {
      let [k, start] = a[i++];
      if (k === "}" && d) return out;
      while (pos < start) if (t[pos++] === "\n") line++;
      let l = line,
        op = "",
        v = k;
      if (/^[!?<>]?=$|^[<>]$/.test(a[i]?.[0])) {
        op = a[i++][0];
        v = a[i++]?.[0];
        if (!v || v === "}") throw Error("Missing script value at " + l);
      } else k = "";
      out.push({
        k: k.replace(/^"|"$/g, ""),
        op,
        v: v === "{" ? parse(d + 1) : v.replace(/^"|"$/g, ""),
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
      val: require("crypto").createHash("sha256").update(val).digest("hex"),
      sample: val.slice(0, 260),
      line,
      kind,
    });
  }
  if (id === "1158310" && /\.(txt|gui|yml)$/.test(path))
    return require("./ck3").definitions(path, t);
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
