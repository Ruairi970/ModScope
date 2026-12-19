// Strict checks on the files a CK3 patch writes, before it is offered.
// Each check follows a rule the game or ck3-tiger enforces (docs/CK3-Modding-Rules.md):
//   Encoding     UTF-8 with one BOM on every .txt and .yml [tiger pdxfile.rs,
//                wiki Modding]
//   Syntax       balanced braces and quotes [tiger parse errors]
//   Names        plain lowercase ASCII paths that sort as planned; Windows paths
//                stay well under 260 characters
//   Localisation name ends in _l_<language>.yml, the header is l_<language>:,
//                and a language folder matches [tiger data/localization.rs]
//   Descriptor   name, version and supported_version "<major>.<minor>.*" for
//                the scanned game version [wiki Mod_structure]
//   References   every name the patch refers to (scripted triggers and
//                effects, events, traits, modifiers, ...) already appears in the
//                files it was built from, so the patch introduces no new
//                reference that could be missing
const p = require("path").posix;
const ck3 = require("../ck3");
const { problems } = require("./encoding");
const { locLang, locFolder } = require("./ck3rules");
const { readText } = require("./encoding");

const NAME = /^[a-z0-9_.~\/-]+$/;
function refs(path, text) {
  let out = new Set();
  try {
    for (let r of ck3.definitions(path, text, false))
      if (r.kind === "reference") out.add(r.key);
  } catch {}
  return out;
}
function descriptor(text, version, launcher) {
  let bad = [];
  let field = (k) =>
    text.match(new RegExp("^" + k + '\\s*=\\s*"([^"]*)"', "m"))?.[1];
  if (!field("name")) bad.push("no name");
  if (!field("version")) bad.push("no version");
  let sv = field("supported_version");
  let want = String(version || "").match(/^\d+\.\d+/)?.[0];
  if (want && sv !== want + ".*")
    bad.push(
      "supported_version is " + (sv || "missing") + ", expected " + want + ".*",
    );
  if (sv && !/^\d+(\.(\d+|\*)){1,3}$/.test(sv))
    bad.push("supported_version " + sv + " is not a version pattern");
  if (launcher && !field("path"))
    bad.push("the launcher .mod file has no path");
  if (!launcher && field("path")) bad.push("descriptor.mod must not set path");
  return bad;
}
// files: Map path -> text (as written). sources: Map path -> [source files].
// Returns [{ name, ok, detail }].
function check({ files, launcher, version, sources, read }) {
  let out = [];
  const add = (name, ok, detail) => out.push({ name, ok, detail });
  let enc = [],
    syn = [],
    names = [],
    loc = [],
    newRefs = [];
  for (let [path, text] of files) {
    if (path === "README.txt" || path.endsWith(".json")) continue;
    let buf = read(path);
    for (let x of problems(buf, path)) enc.push(path + ": " + x);
    if (path !== "descriptor.mod" && (!NAME.test(path) || path.length > 180))
      names.push(path);
    if (path.endsWith(".yml")) {
      let lang = locLang(path),
        folder = locFolder(path),
        head = text
          .replace(/^\uFEFF/, "")
          .split(/\r?\n/)
          .find((l) => l.trim() && !/^\s*#/.test(l));
      if (!lang) loc.push(path + ": name must end in _l_<language>.yml");
      else {
        if (folder && folder !== lang)
          loc.push(path + ": in the " + folder + " folder");
        if (!head || head.trim().replace(/\s*#.*$/, "") !== "l_" + lang + ":")
          loc.push(path + ": first line is not l_" + lang + ":");
      }
    } else if (path.endsWith(".txt") && path !== "README.txt") {
      let bad = ck3.syntax(text.replace(/^\uFEFF/, ""));
      if (bad) syn.push(path + ": " + bad[0] + " at line " + bad[1]);
      let from = sources?.get(path);
      if (from?.length) {
        let have = new Set();
        for (let f of from)
          try {
            for (let r of refs(path, readText(f.file, f.path).text))
              have.add(r);
          } catch {}
        for (let r of refs(path, text.replace(/^\uFEFF/, "")))
          if (!have.has(r)) newRefs.push(path + ": " + r);
      }
    }
  }
  add(
    "Encoding",
    !enc.length,
    enc.length
      ? enc.slice(0, 10).join("; ")
      : "Every script and localisation file is UTF-8 with one byte order mark.",
  );
  add(
    "Syntax",
    !syn.length,
    syn.length
      ? syn.slice(0, 10).join("; ")
      : "Braces and quotes balance in every script file.",
  );
  add(
    "File names",
    !names.length,
    names.length
      ? "Unsafe or too long: " + names.slice(0, 10).join(", ")
      : "Lowercase ASCII paths, short enough for Windows.",
  );
  if ([...files.keys()].some((x) => x.endsWith(".yml")))
    add(
      "Localisation files",
      !loc.length,
      loc.length
        ? loc.slice(0, 10).join("; ")
        : "Names, headers and language folders match.",
    );
  let d = [
    ...descriptor(files.get("descriptor.mod") || "", version, false),
    ...(launcher ? descriptor(launcher, version, true) : []),
  ];
  add(
    "Descriptor",
    !d.length,
    d.length
      ? d.join("; ")
      : "descriptor.mod and the launcher .mod file name the patch" +
          (version
            ? " and support game version " +
              String(version).match(/^\d+\.\d+/)?.[0] +
              ".*"
            : "") +
          ".",
  );
  add(
    "No new references",
    !newRefs.length,
    newRefs.length
      ? "Names not found in the source files: " +
          newRefs.slice(0, 10).join(", ")
      : "Every trigger, effect, event and other name the patch uses appears in the files it was built from.",
  );
  return out;
}
module.exports = { check, descriptor, refs };
