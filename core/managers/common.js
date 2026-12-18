const fs = require("fs"),
  p = require("path");
// Every manager reports mods in this one shape so the UI never cares where a list came from.
//   position   1-based order, or null when the source gives none
//   enabled    false only when the source explicitly says so
//   name       display name, steamId / pdxId: Workshop and Paradox Mods IDs (strings)
//   descriptor launcher descriptor such as "mod/ugc_123.mod"; path: folder on disk
const idStr = (v) => (v == null || v === "" ? null : String(v).trim() || null);
function entry(x) {
  return {
    position: x.position ?? null,
    enabled: x.enabled !== false,
    name: x.name == null ? null : String(x.name),
    steamId: idStr(x.steamId),
    pdxId: idStr(x.pdxId),
    descriptor: x.descriptor == null ? null : String(x.descriptor),
    path: x.path == null ? null : String(x.path),
    ...(x.source != null && { source: String(x.source) }),
    ...(x.status != null && { status: String(x.status) }),
    ...(x.unresolved && { unresolved: true }),
  };
}
// Launcher positions are zero-padded hex text in older databases and integers in newer
// ones. Same-width strings sort correctly as text, so only width and text are compared.
function comparePosition(a, b) {
  if (typeof a === "number" && typeof b === "number") return a - b;
  let x = String(a ?? ""),
    y = String(b ?? "");
  return x.length - y.length || (x < y ? -1 : x > y ? 1 : 0);
}
function readJson(file, limit = 33554432) {
  if (fs.statSync(file).size > limit)
    throw Error(
      p.basename(file) + " is larger than the " + limit + " byte limit",
    );
  return JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
}
// dlc_load.json: the list the game itself reads. Always available, never complete.
function fromDlcLoad(userDir) {
  let json = readJson(p.join(userDir, "dlc_load.json")),
    list = json?.enabled_mods;
  if (!Array.isArray(list))
    throw Error("dlc_load.json has no enabled_mods list");
  return list
    .filter((x) => typeof x === "string")
    .map((d, i) =>
      entry({
        position: i + 1,
        descriptor: d,
        name: p.posix.basename(d.replaceAll("\\", "/")),
      }),
    );
}
const unsupported = (reason) => ({ ok: false, reason });
module.exports = {
  entry,
  idStr,
  comparePosition,
  readJson,
  fromDlcLoad,
  unsupported,
};
