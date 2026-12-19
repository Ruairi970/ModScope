// Builds the Windows x64 release of ModScope into Release\:
//   Release\ModScope\ModScope.exe          the app, ready to run
//   Release\Packages\ModScope-win-x64.zip  portable ZIP of that folder
//   Release\Packages\ModScope-Setup.exe    per-user installer (needs NSIS)
const fs = require("fs"),
  { join: j } = require("path"),
  t = require("./build/tools");
process.chdir(__dirname);
const zip = t.runtime(),
  out = t.output(),
  dest = j(out, "ModScope"),
  app = j(dest, "resources", "app"),
  pkgs = t.packages();
t.remove(dest);
t.extract(zip, dest);
fs.renameSync(j(dest, "electron.exe"), j(dest, "ModScope.exe"));
// The UI is English only, so keep just the English Chromium locale packs
// (Chromium falls back to en-US for any other system language). Saves ~46 MB.
const KEEP_LOCALES = new Set(["en-US.pak", "en-GB.pak"]);
for (const f of fs.readdirSync(j(dest, "locales")))
  if (!KEEP_LOCALES.has(f)) fs.rmSync(j(dest, "locales", f));
t.mkdir(app);
for (const f of [
  "core",
  "ui",
  "package.json",
  "desktop.js",
  "worker.js",
  "preload.js",
  "updater.js",
])
  fs.cpSync(f, j(app, f), { recursive: true });
t.dependencies(app);
for (const f of [
  ...fs.readdirSync(".").filter((x) => x.endsWith(".md")),
  "LICENSE",
  "docs",
])
  fs.cpSync(f, j(dest, f), { recursive: true });
t.zip(out, "ModScope", j(pkgs, "ModScope-win-x64.zip"));
t.remove(j(pkgs, "ModScope-Setup.exe"));
const remove = j(t.work(), "ModScope-remove.nsh"),
  paths = fs
    .readdirSync(dest, { recursive: true })
    .sort((a, b) => b.length - a.length);
fs.writeFileSync(
  remove,
  paths
    .map(
      (f) =>
        (fs.statSync(j(dest, f)).isDirectory() ? "RMDir" : "Delete") +
        ' "$INSTDIR\\' +
        f.replaceAll("/", "\\") +
        '"',
    )
    .join("\n"),
);
t.nsis("installer.nsi", {
  SRC: dest,
  REMOVE: remove,
  OUT: pkgs,
  VERSION: require("./package.json").version,
});
t.sums();
console.log(
  "ModScope " + require("./package.json").version + " built in " + out,
);
