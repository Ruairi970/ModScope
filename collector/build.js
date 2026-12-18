const fs = require("fs"),
  p = require("path"),
  run = (name, ...args) =>
    require("child_process").execFileSync(name, args, { stdio: "inherit" });
process.chdir(p.join(__dirname, ".."));
const win = process.env.ELECTRON_WIN,
  root = fs.mkdtempSync(p.join(require("os").tmpdir(), "collector-")),
  out = p.resolve(process.env.OUTPUT || "dist"),
  dest = p.join(root, "Collector"),
  app = p.join(dest, "resources/app");
if (
  require("crypto")
    .createHash("sha256")
    .update(fs.readFileSync(win))
    .digest("hex") !==
  "43f2f823a263ee7d3ac71282e26c417c9e4417bbefdfa97ede3fde15daf5a46d"
)
  throw Error("Check Electron 41.10.7 x64 archive");
fs.mkdirSync(out, { recursive: true });
console.log(root);
run("unzip", "-q", win, "-d", dest);
fs.renameSync(
  p.join(dest, "electron.exe"),
  p.join(dest, "ModScopeCollector.exe"),
);
fs.mkdirSync(p.join(app, "collector"), { recursive: true });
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
for (const [dir, info] of Object.entries(
  require("../package-lock.json").packages,
))
  if (dir && !info.dev) fs.cpSync(dir, p.join(app, dir), { recursive: true });
process.chdir(root);
run("zip", "-qr", "-1", p.join(out, "Collector-portable.zip"), "Collector");
run(
  process.env.MAKENSIS || "makensis",
  "-V2",
  "-DOUT=" + out,
  "-DROOT=" + root,
  p.join(__dirname, "launcher.nsi"),
);
