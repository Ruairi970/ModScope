// Phase 4: try Crusader Kings III texture settings. Reads pdx_settings.txt,
// changes only the value of texture_quality, texture_streaming or
// texture_streaming_cache, and keeps every other byte. Every write backs up the
// file first, refuses if the file changed since it was read, goes through a
// temporary file and is read back. Only while the game is not running.
const fs = require("fs"),
  p = require("path"),
  crypto = require("crypto"),
  { execFileSync } = require("child_process");

const sha = (x) => crypto.createHash("sha256").update(x).digest("hex");
const NAME = "pdx_settings.txt";
const MAX = 4 * 1024 * 1024;
// Key -> the field inside its block and the values allowed.
const KEYS = {
  texture_quality: { field: "value", allowed: ["low", "medium", "high"] },
  texture_streaming: { field: "enabled", allowed: ["yes", "no"] },
  texture_streaming_cache: { field: "value", number: [256, 16384] },
};
const file = (s) => {
  let user = s?.userDir?.path;
  if (!user)
    throw Error("The game's user folder was not found. Set it in Settings.");
  return p.join(user, NAME);
};
// Find each key's block and the exact span of its value.
function parse(text) {
  let out = {};
  for (let [key, k] of Object.entries(KEYS)) {
    let re = new RegExp('"' + key + '"\\s*=\\s*\\{', "g"),
      m = re.exec(text);
    if (!m) continue;
    let open = m.index + m[0].length,
      close = text.indexOf("}", open);
    if (close < 0) continue;
    let inner = text.slice(open, close),
      f = new RegExp("(^|\\s)" + k.field + '\\s*=\\s*("[^"]*"|[^\\s}]+)').exec(
        inner,
      );
    if (!f) continue;
    let start = open + f.index + f[0].length - f[2].length;
    out[key] = {
      raw: f[2],
      value: f[2].replace(/^"|"$/g, ""),
      quoted: f[2].startsWith('"'),
      start,
      end: start + f[2].length,
    };
  }
  return out;
}
function load(f) {
  let st = fs.lstatSync(f);
  if (!st.isFile() || st.size > MAX)
    throw Error("Not a regular file or too large: " + f);
  let buf = fs.readFileSync(f);
  return { buf, text: buf.toString("latin1") };
}
function read(s) {
  let f = file(s);
  if (!fs.existsSync(f)) return { file: f, found: false, values: {} };
  let x = load(f),
    found = parse(x.text);
  return {
    file: f,
    found: true,
    sha: sha(x.buf),
    values: Object.fromEntries(
      Object.entries(found).map(([k, v]) => [k, v.value]),
    ),
  };
}
function running(platform = process.platform) {
  if (platform !== "win32") return false;
  try {
    return /ck3\.exe/i.test(
      execFileSync(
        "tasklist",
        ["/FI", "IMAGENAME eq ck3.exe", "/NH", "/FO", "CSV"],
        { encoding: "utf8", windowsHide: true },
      ),
    );
  } catch {
    // Fail closed: without tasklist there is no telling, and CK3 rewrites the
    // file when it exits.
    throw Error(
      "ModScope could not check whether Crusader Kings III is running, so it left pdx_settings.txt alone. Close the game and try again.",
    );
  }
}
const store = (data) => {
  let d = p.join(data, "pdx-settings");
  fs.mkdirSync(d, { recursive: true });
  return d;
};
function backups(data) {
  let d = store(data);
  return fs
    .readdirSync(d)
    .filter((x) => x.endsWith(".json"))
    .map((x) => {
      try {
        let b = JSON.parse(fs.readFileSync(p.join(d, x), "utf8"));
        return { id: b.id, label: b.label, time: b.time, values: b.values };
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .sort((a, b) => b.time - a.time);
}
const KEEP = 20;
function backup(data, buf, label) {
  // Each backup holds the whole file; keep the newest KEEP - 1 plus this one.
  for (let old of backups(data).slice(KEEP - 1))
    fs.rmSync(p.join(store(data), old.id + ".json"), { force: true });
  let id = Date.now() + "-" + crypto.randomBytes(2).toString("hex");
  let values = Object.fromEntries(
    Object.entries(parse(buf.toString("latin1"))).map(([k, v]) => [k, v.value]),
  );
  fs.writeFileSync(
    p.join(store(data), id + ".json"),
    JSON.stringify({
      id,
      label,
      time: Date.now(),
      sha: sha(buf),
      values,
      bytes: buf.toString("base64"),
    }),
  );
  return id;
}
function sweep(f) {
  let dir = p.dirname(f),
    base = p.basename(f) + ".modscope-";
  try {
    for (let x of fs.readdirSync(dir))
      if (x.startsWith(base) && /^[0-9a-f]{6}$/.test(x.slice(base.length)))
        fs.rmSync(p.join(dir, x), { force: true });
  } catch {}
}
function replace(f, base, bytes) {
  let now = sha(fs.readFileSync(f));
  if (now !== base)
    throw Error(
      "pdx_settings.txt changed since ModScope read it. Read it again and retry.",
    );
  sweep(f);
  let tmp = f + ".modscope-" + crypto.randomBytes(3).toString("hex");
  let fd = fs.openSync(tmp, "wx");
  try {
    fs.writeSync(fd, bytes);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  try {
    fs.renameSync(tmp, f);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
  if (sha(fs.readFileSync(f)) !== sha(bytes))
    throw Error("pdx_settings.txt did not save correctly. Restore a backup.");
}
// changes: { texture_quality: "medium", texture_streaming: "yes", texture_streaming_cache: 2048 }
function apply(s, data, { base, changes }, { isRunning = running } = {}) {
  if (isRunning())
    throw Error(
      "Close Crusader Kings III first. It rewrites this file when it exits.",
    );
  let f = file(s),
    x = load(f),
    found = parse(x.text),
    edits = [];
  if (sha(x.buf) !== base)
    throw Error(
      "pdx_settings.txt changed since ModScope read it. Read it again and retry.",
    );
  for (let [key, v] of Object.entries(changes || {})) {
    let k = KEYS[key];
    if (!k) throw Error("Unknown setting " + key);
    v = String(v);
    if (k.allowed && !k.allowed.includes(v))
      throw Error("Invalid value for " + key);
    if (
      k.number &&
      !(/^\d+$/.test(v) && +v >= k.number[0] && +v <= k.number[1])
    )
      throw Error(
        key +
          " must be a whole number from " +
          k.number[0] +
          " to " +
          k.number[1],
      );
    let at = found[key];
    if (!at)
      throw Error(
        key +
          " is not in pdx_settings.txt. Change it once in the game's options, then try again.",
      );
    if (at.value === v) continue;
    edits.push({ ...at, text: at.quoted ? '"' + v + '"' : v });
  }
  if (!edits.length) return { file: f, unchanged: true };
  let text = x.text;
  for (let e of edits.sort((a, b) => b.start - a.start))
    text = text.slice(0, e.start) + e.text + text.slice(e.end);
  // Every byte outside the edited values is unchanged, and the values read back.
  let after = parse(text);
  for (let [key, v] of Object.entries(changes))
    if (after[key]?.value !== String(v))
      throw Error("Could not change " + key + " safely. Nothing was changed.");
  let rest = (t, spans) => {
    let out = "",
      i = 0;
    for (let sp of spans.sort((a, b) => a.start - b.start)) {
      out += t.slice(i, sp.start);
      i = sp.end;
    }
    return out + t.slice(i);
  };
  if (rest(x.text, Object.values(found)) !== rest(text, Object.values(after)))
    throw Error("Edit would change other bytes. Nothing was changed.");
  let id = backup(
    data,
    x.buf,
    "Before " +
      edits
        .map((e) => Object.keys(found).find((k) => found[k].start === e.start))
        .join(", "),
  );
  let bytes = Buffer.from(text, "latin1");
  replace(f, base, bytes);
  return {
    file: f,
    backup: id,
    sha: sha(bytes),
    values: Object.fromEntries(
      Object.entries(after).map(([k, v]) => [k, v.value]),
    ),
  };
}
function restore(s, data, { id, base }, { isRunning = running } = {}) {
  if (isRunning()) throw Error("Close Crusader Kings III first.");
  if (!/^[\w-]+$/.test(String(id))) throw Error("Invalid backup");
  let f = file(s),
    b = JSON.parse(fs.readFileSync(p.join(store(data), id + ".json"), "utf8")),
    bytes = Buffer.from(b.bytes, "base64");
  if (sha(bytes) !== b.sha) throw Error("This backup is damaged.");
  let x = load(f);
  if (sha(x.buf) === b.sha) return { file: f, unchanged: true };
  let before = backup(data, x.buf, "Before restoring " + b.label);
  replace(f, base || sha(x.buf), bytes);
  return { file: f, backup: before, sha: b.sha };
}
module.exports = {
  KEYS,
  parse,
  read,
  apply,
  restore,
  backups,
  running,
  NAME,
  KEEP,
};
