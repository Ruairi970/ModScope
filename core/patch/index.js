// Patch Builder entry points used by worker.js. See docs/Patch-Builder.md.
const fs = require("fs"),
  p = require("path");
const { plan, supported } = require("./plan");
const { build } = require("./build");
const manifest = require("./manifest");
const { rescan } = require("./verify");
const xcom = require("./xcom");

// Patches ModScope can see: installed copies found by the scan, plus folders
// the user built earlier (passed by the UI).
function status(s, dirs = []) {
  let found = new Set();
  for (let m of s?.mods || [])
    if (m.path && !m.missing && fs.existsSync(p.join(m.path, manifest.NAME)))
      found.add(m.path);
  for (let d of dirs)
    if (typeof d === "string" && fs.existsSync(p.join(d, manifest.NAME)))
      found.add(d);
  return [...found].map((dir) => {
    try {
      let r = manifest.status(dir, s),
        m = r.manifest;
      delete r.manifest;
      r.installed = s?.mods?.some((x) => x.path === dir) || false;
      if (String(m.gameId) === "268500") {
        let ops = m.operations.filter((x) => x.values);
        if (ops.length) r.outcome = xcom.outcome(s?.userDir?.path, ops);
      }
      return r;
    } catch (e) {
      return { dir, state: "Unreadable", reasons: [e.message] };
    }
  });
}
module.exports = {
  plan,
  build,
  status,
  remove: (dir, g) => manifest.remove(dir, g),
  rescan,
  supported,
};
