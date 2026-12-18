const fs = require("fs"),
  { join: j, resolve } = require("path"),
  { execFileSync } = require("child_process"),
  crypto = require("crypto");
const run = (bin, ...args) => execFileSync(bin, args, { stdio: "inherit" });
const version = require("./package-lock.json").packages["node_modules/electron"]
  .version;
const zip = resolve(process.env.ELECTRON_WIN || "electron.zip");
if (!fs.existsSync(zip))
  run(
    "curl",
    "-fL",
    "https://github.com/electron/electron/releases/download/v" +
      version +
      "/electron-v" +
      version +
      "-win32-x64.zip",
    "-o",
    zip,
  );
if (
  crypto.createHash("sha256").update(fs.readFileSync(zip)).digest("hex") !==
  "43f2f823a263ee7d3ac71282e26c417c9e4417bbefdfa97ede3fde15daf5a46d"
)
  throw Error("Runtime SHA mismatch");
const root = fs.mkdtempSync(j(require("os").tmpdir(), "modscope-build-")),
  dest = j(root, "ModScope"),
  app = j(dest, "resources/app"),
  out = resolve(process.env.OUTPUT || "dist");
fs.mkdirSync(out, { recursive: true });
run("unzip", "-q", zip, "-d", dest);
fs.renameSync(j(dest, "electron.exe"), j(dest, "ModScope.exe"));
fs.mkdirSync(app, { recursive: true });
for (let f of [
  "core",
  "ui",
  "package.json",
  "desktop.js",
  "worker.js",
  "preload.js",
])
  fs.cpSync(f, j(app, f), { recursive: true });
for (let [dir, info] of Object.entries(require("./package-lock.json").packages))
  if (dir && !info.dev) fs.cpSync(dir, j(app, dir), { recursive: true });
for (let f of [...fs.readdirSync(".").filter((x) => x.endsWith(".md")), "docs"])
  fs.cpSync(f, j(dest, f), { recursive: true });
let portable = j(out, "ModScope-win-x64.zip");
if (fs.existsSync(portable)) throw Error("Use a fresh output directory");
execFileSync("zip", ["-q", "-r", "-1", portable, "ModScope"], {
  cwd: root,
  stdio: "inherit",
});
if (!process.env.NO_SETUP) {
  let paths = fs
    .readdirSync(dest, { recursive: true })
    .sort((a, b) => b.length - a.length);
  fs.writeFileSync(
    j(root, "remove.nsh"),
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
  run(
    process.env.MAKENSIS || "makensis",
    "-V2",
    "-DROOT=" + root,
    "-DOUT=" + out,
    "installer.nsi",
  );
}
