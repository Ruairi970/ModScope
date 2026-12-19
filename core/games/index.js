// Game definitions are data: one JSON file per game in this folder. A new game
// whose launcher and mod formats ModScope already reads needs only a new file.
// The formats each field may name, and what every field means, are in
// docs/Adapters.md.
//
// Paths are templates: {game} is the install folder, {user} the game's user
// data folder, {home} the user's home folder and {local} Windows' LocalAppData.
const fs = require("fs"),
  p = require("path");

const FORMATS = {
  activation: [
    "paradox-dlc-load",
    "paradox-content-load",
    "xcom-modoptions",
    "gem-options",
    "rimworld-modsconfig",
    "plugins-txt",
    "zomboid-server-ini",
    "bannerlord-launcherdata",
  ],
  metadata: [
    "paradox-descriptor",
    "paradox-metadata-json",
    "xcommod",
    "gem-modinfo",
    "rimworld-about",
    "tes4-plugin",
    "zomboid-modinfo",
    "bannerlord-submodule",
  ],
  version: [
    "paradox-launcher-settings",
    "rimworld-version",
    "bannerlord-version",
  ],
};
const str = (x) => typeof x === "string" && x.trim() !== "";
const strs = (x) => Array.isArray(x) && x.length > 0 && x.every(str);

// Throws with the file name and field when a definition is malformed, so a
// broken game file is caught by the tests instead of at scan time.
function check(g, file = g?.id) {
  const fail = (why) => {
    throw Error("Game definition " + file + ": " + why);
  };
  if (!g || typeof g !== "object") fail("not an object");
  if (!/^\d+$/.test(g.id || "")) fail("id must be a Steam app ID");
  if (!str(g.title)) fail("title is required");
  if (!strs(g.mods)) fail("mods must list at least one folder");
  if (g.userDir != null && !str(g.userDir)) fail("userDir must be text");
  if (g.userPath != null && !str(g.userPath.default))
    fail("userPath needs a default");
  for (const k of ["vanilla", "logs", "implicitPlugins"])
    if (g[k] != null && !strs(g[k])) fail(k + " must be a list of text");
  if (g.activation) {
    if (!FORMATS.activation.includes(g.activation.format))
      fail("unknown activation format " + g.activation.format);
    if (g.activation.file != null && !str(g.activation.file))
      fail("activation.file must be text");
  }
  if (g.metadata != null && !FORMATS.metadata.includes(g.metadata))
    fail("unknown metadata format " + g.metadata);
  if (g.version && !FORMATS.version.includes(g.version.format))
    fail("unknown version format " + g.version.format);
  if (!str(g.coverage)) fail("coverage is required");
  return g;
}

function load(dir = __dirname) {
  const out = {};
  for (const f of fs.readdirSync(dir).sort()) {
    if (!f.endsWith(".json")) continue;
    const g = check(JSON.parse(fs.readFileSync(p.join(dir, f), "utf8")), f);
    if (out[g.id]) throw Error("Game definition " + f + ": duplicate id");
    out[g.id] = Object.freeze(g);
  }
  return out;
}
const games = load();
const get = (id) => games[String(id)] || null;
const paradox = (id) => get(id)?.family === "paradox";

// Fill a path template. A template that needs a folder that is not known
// ({user} with no user folder) gives "".
function expand(t, v) {
  let missing = false;
  const out = t.replace(/\{(game|user|home|local)\}/g, (_, k) => {
    if (!v[k]) missing = true;
    return v[k] || "";
  });
  return missing ? "" : p.normalize(out);
}

module.exports = { games, get, paradox, expand, check, load, FORMATS };
