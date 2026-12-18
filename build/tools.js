// Shared packaging helpers for package.js and collector/build.js.
// They run on Windows (Visual Studio or a command prompt) and on Linux.
const fs = require("fs"),
  p = require("path"),
  crypto = require("crypto"),
  { execFileSync } = require("child_process");

const root = p.join(__dirname, ".."),
  windows = process.platform === "win32",
  version = require("../package-lock.json").packages["node_modules/electron"]
    .version,
  SHA256 = "43f2f823a263ee7d3ac71282e26c417c9e4417bbefdfa97ede3fde15daf5a46d";

const run = (bin, args, opts = {}) =>
  execFileSync(bin, args, { stdio: "inherit", ...opts });

// Windows ships bsdtar, which reads and writes ZIP files. Use it by full
// path so a GNU tar from Git or MSYS on PATH is never picked up instead.
const tar = () =>
  p.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe");

// Finished files go here: Release\ModScope, Release\Collector, Release\Packages.
const output = () => p.resolve(root, process.env.OUTPUT || "Release");
const packages = () => mkdir(p.join(output(), "Packages"));
// Downloads and other build leftovers go here, never next to the results.
const work = () => mkdir(p.resolve(root, process.env.INTERMEDIATE || "obj"));

function mkdir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function remove(target) {
  try {
    fs.rmSync(target, { recursive: true, force: true });
  } catch (e) {
    if (e.code === "EBUSY" || e.code === "EPERM")
      throw Error(
        "Cannot replace " +
          target +
          ". Close ModScope and any window open in that folder, then build again.",
      );
    throw e;
  }
}

// The pinned Windows x64 Electron runtime, downloaded once and cached in obj\.
function runtime() {
  const cached = p.join(work(), "electron-v" + version + "-win32-x64.zip"),
    zip = p.resolve(process.env.ELECTRON_WIN || cached);
  if (!fs.existsSync(zip)) {
    console.log("Downloading Electron " + version + " for Windows x64...");
    run("curl", [
      "-fL",
      "https://github.com/electron/electron/releases/download/v" +
        version +
        "/electron-v" +
        version +
        "-win32-x64.zip",
      "-o",
      zip + ".part",
    ]);
    fs.renameSync(zip + ".part", zip);
  }
  const hash = crypto
    .createHash("sha256")
    .update(fs.readFileSync(zip))
    .digest("hex");
  if (hash !== SHA256) {
    if (zip === cached) fs.rmSync(zip);
    throw Error("Electron " + version + " runtime SHA256 mismatch: " + zip);
  }
  return zip;
}

function extract(zip, dest) {
  mkdir(dest);
  if (windows) run(tar(), ["-xf", zip, "-C", dest]);
  else run("unzip", ["-q", zip, "-d", dest]);
}

// Zips the folder `name` inside `parent`, keeping `name` as the top folder.
function zip(parent, name, file) {
  remove(file);
  if (windows) run(tar(), ["-a", "-cf", file, "-C", parent, name]);
  else run("zip", ["-q", "-r", "-1", file, name], { cwd: parent });
}

function makensis() {
  if (process.env.MAKENSIS) return process.env.MAKENSIS;
  if (windows)
    for (const base of [
      process.env["ProgramFiles(x86)"],
      process.env.ProgramFiles,
    ]) {
      const exe = base && p.join(base, "NSIS", "makensis.exe");
      if (exe && fs.existsSync(exe)) return exe;
    }
  return "makensis";
}

// Builds an NSIS installer. Skipped with a warning when NSIS is missing,
// so the app folder and portable ZIP are still produced.
function nsis(script, defines) {
  if (process.env.NO_SETUP) return false;
  const args = [
    "-V2",
    ...Object.entries(defines).map(([k, v]) => "-D" + k + "=" + v),
    script,
  ];
  try {
    run(makensis(), args);
    return true;
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
    console.warn(
      "warning: NSIS (makensis) was not found, so no installer was built. Install NSIS 3 from https://nsis.sourceforge.io or set MAKENSIS.",
    );
    return false;
  }
}

// Writes SHA256SUMS.txt for everything in Release\Packages.
function sums() {
  const dir = packages(),
    lines = fs
      .readdirSync(dir)
      .filter((f) => f !== "SHA256SUMS.txt")
      .sort()
      .map(
        (f) =>
          crypto
            .createHash("sha256")
            .update(fs.readFileSync(p.join(dir, f)))
            .digest("hex") +
          "  " +
          f,
      );
  fs.writeFileSync(p.join(dir, "SHA256SUMS.txt"), lines.join("\n") + "\n");
}

// Copies the production dependencies listed in package-lock.json.
function dependencies(app) {
  for (const [dir, info] of Object.entries(
    require("../package-lock.json").packages,
  ))
    if (dir && !info.dev)
      fs.cpSync(p.join(root, dir), p.join(app, dir), { recursive: true });
}

// Removes one app's results. Used by Visual Studio's Clean command.
function clean(name) {
  const files = {
    ModScope: [
      "ModScope",
      "Packages/ModScope-win-x64.zip",
      "Packages/ModScope-Setup.exe",
    ],
    Collector: [
      "Collector",
      "Packages/Collector-portable.zip",
      "Packages/ModScopeCollector.exe",
    ],
  }[name];
  if (!files) throw Error("Unknown app " + name);
  for (const f of files) remove(p.join(output(), f));
  if (fs.existsSync(p.join(output(), "Packages"))) sums();
}

module.exports = {
  root,
  version,
  output,
  packages,
  work,
  mkdir,
  remove,
  runtime,
  extract,
  zip,
  nsis,
  sums,
  dependencies,
  clean,
};

if (require.main === module) {
  const [command, name] = process.argv.slice(2);
  if (command === "clean") clean(name);
  else throw Error("Usage: node build/tools.js clean ModScope|Collector");
}
