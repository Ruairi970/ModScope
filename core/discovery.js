const fs = require("fs"),
  p = require("path"),
  os = require("os");
const { join: j } = p;
const list = (d) => {
  try {
    return fs
      .readdirSync(d, { withFileTypes: true })
      .filter((x) => !x.isSymbolicLink())
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
};
function read(f, max = 4194304) {
  let s = fs.lstatSync(f);
  if (!s.isFile() || s.size > max)
    throw Error("Not regular or exceeds read limit: " + f);
  return fs.readFileSync(f, "utf8").replace(/^\uFEFF/, "");
}
function optional(f) {
  try {
    return read(f);
  } catch {
    return "";
  }
}
const lower = (x) =>
  String(x ?? "")
    .replaceAll("\\", "/")
    .toLowerCase();
// Read the text subset used by Steam manifests. Do not follow #include or
// conflate quoted braces with object delimiters. Stop at the first broken pair.
function kv(t) {
  let cursor = 0,
    tokens = 0;
  function token() {
    while (cursor < t.length) {
      if (/\s/.test(t[cursor])) cursor++;
      else if (t.startsWith("//", cursor)) {
        cursor = t.indexOf("\n", cursor);
        if (cursor === -1) cursor = t.length;
      } else break;
    }
    if (cursor >= t.length) return null;
    if (++tokens > 500000) throw Error("KeyValues token limit");
    let c = t[cursor++];
    if (c === "{" || c === "}") return { op: c };
    if (c === '"') {
      let value = "";
      while (cursor < t.length) {
        let x = t[cursor++];
        if (x === '"') return { value };
        if (x === "\\" && ["\\", '"'].includes(t[cursor])) x = t[cursor++];
        value += x;
        if (value.length > 524288) throw Error("KeyValues string limit");
      }
      throw Error("Unclosed KeyValues string");
    }
    let start = cursor - 1;
    while (cursor < t.length && !/[\s"{}]/.test(t[cursor])) cursor++;
    return { value: t.slice(start, cursor) };
  }
  let look = token();
  function take() {
    let x = look;
    look = token();
    return x;
  }
  function block(depth) {
    if (depth > 80) throw Error("KeyValues depth");
    let result = Object.create(null);
    while (look) {
      let key = take();
      if (key.op === "}" && depth) return result;
      if (key.op || !look || look.op === "}")
        throw Error("Malformed KeyValues pair");
      let v = take();
      result[key.value.toLowerCase()] =
        v.op === "{" ? block(depth + 1) : v.value;
      if (/^\[\!?\$[\w]+\]$/.test(look?.value)) take();
    }
    if (depth) throw Error("Unclosed KeyValues");
    return result;
  }
  return block(0);
}
function roots() {
  let a = [
    process.env.STEAM_PATH,
    j(process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)", "Steam"),
    j(os.homedir(), ".local/share/Steam"),
    j(os.homedir(), ".steam/steam"),
    j(os.homedir(), ".var/app/com.valvesoftware.Steam/.local/share/Steam"),
    j(os.homedir(), "Library/Application Support/Steam"),
  ];
  if (process.platform === "win32")
    try {
      a.unshift(
        require("child_process")
          .execFileSync(
            j(process.env.SystemRoot, "System32/reg.exe"),
            ["query", "HKCU\\Software\\Valve\\Steam", "/v", "SteamPath"],
            { windowsHide: true, encoding: "utf8" },
          )
          .match(/REG_SZ\s+(.+)/)[1]
          .trim(),
      );
    } catch {}
  return a.filter((x) => x && fs.existsSync(x));
}
function discover(extra = []) {
  let libs = new Set(),
    canonical = new Set(),
    games = [],
    errors = [];
  function register(path) {
    let key = p.resolve(path);
    try {
      key = fs.realpathSync.native(key);
    } catch {}
    if (process.platform === "win32") key = lower(key);
    if (!canonical.has(key)) {
      canonical.add(key);
      libs.add(p.resolve(path));
    }
  }
  for (let d of [...roots(), ...extra]) {
    let apps =
      p.basename(d).toLowerCase() === "steamapps" ? d : j(d, "steamapps");
    register(apps);
    try {
      let source = [
        j(apps, "libraryfolders.vdf"),
        j(apps, "../config/libraryfolders.vdf"),
      ].find(fs.existsSync);
      if (!source) continue;
      let folders = kv(read(source)).libraryfolders;
      for (let [k, x] of Object.entries(folders || {}))
        if (/^\d+$/.test(k) && typeof (x.path || x) === "string") {
          let root = x.path || x;
          if (
            !p.isAbsolute(root) ||
            root.startsWith("\\\\") ||
            root.startsWith("//")
          ) {
            errors.push("Skipped non-local library path " + root);
            continue;
          }
          register(j(root, "steamapps"));
        }
    } catch (e) {
      errors.push(d + " " + e.message);
    }
  }
  for (let lib of libs) {
    if (!fs.existsSync(lib)) errors.push("Unavailable library " + lib);
    for (let f of list(lib))
      if (/^appmanifest_\d+\.acf$/i.test(f.name))
        try {
          let a = kv(read(j(lib, f.name))).appstate;
          if (
            !/^\d+$/.test(a.appid) ||
            a.appid !== f.name.match(/\d+/)[0] ||
            typeof a.installdir !== "string" ||
            !a.installdir ||
            a.installdir === "." ||
            /[\\\/:]/.test(a.installdir) ||
            a.installdir.includes("..")
          )
            throw Error("Invalid manifest");
          games.push({
            id: a.appid,
            name: typeof a.name === "string" ? a.name : a.installdir,
            stateFlags: a.stateflags,
            bytesToDownload: a.bytestodownload,
            bytesDownloaded: a.bytesdownloaded,
            dir: j(lib, "common", a.installdir),
            lib,
            build: a.buildid,
            updated: a.lastupdated,
            missing: !fs.existsSync(j(lib, "common", a.installdir)),
            libraries: [...libs],
          });
        } catch (e) {
          errors.push(f.name + " " + e.message);
        }
  }
  return {
    games,
    errors,
    libraries: [...libs].filter((x) => fs.existsSync(x)),
  };
}
module.exports = { list, read, optional, lower, kv, discover, j };
