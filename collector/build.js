// Builds the Windows x64 release of ModScope Collector into Release\:
//   Release\Collector\ModScopeCollector.exe     the app, ready to run
//   Release\Packages\Collector-portable.zip     portable ZIP of that folder
//   Release\Packages\ModScopeCollector.exe      single-file launcher (needs NSIS)
const fs = require("fs"),
  p = require("path"),
  t = require("../build/tools");
process.chdir(p.join(__dirname, ".."));
const zip = t.runtime(),
  out = t.output(),
  dest = p.join(out, "Collector"),
  app = p.join(dest, "resources", "app"),
  pkgs = t.packages();
t.remove(dest);
t.extract(zip, dest);
fs.renameSync(
  p.join(dest, "electron.exe"),
  p.join(dest, "ModScopeCollector.exe"),
);
t.mkdir(p.join(app, "collector"));
fs.writeFileSync(
  p.join(app, "package.json"),
  JSON.stringify({ ...require("./package.json"), main: "collector/main.js" }),
);
for (const f of [
  "bridge.js",
  "collect.js",
  "irony.js",
  "index.html",
  "main.js",
  "renderer.js",
  "worker.js",
])
  fs.copyFileSync(p.join("collector", f), p.join(app, "collector", f));
fs.cpSync("core", p.join(app, "core"), { recursive: true });
t.dependencies(app);
t.zip(out, "Collector", p.join(pkgs, "Collector-portable.zip"));
t.remove(p.join(pkgs, "ModScopeCollector.exe"));
t.nsis(p.join(__dirname, "launcher.nsi"), { SRC: dest, OUT: pkgs });
t.sums();
console.log("ModScope Collector built in " + out);
