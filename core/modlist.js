// Mod list backups and quick test switching. This is the only place ModScope
// writes a game's activation file (the list the game reads at start), and only on
// an explicit Apply or Restore. Every write backs up the current list first, is
// checked against the version the user looked at, goes through a temporary file
// and is read back before it counts as done. Mods, game files and launcher
// databases are never touched.
const fs = require("fs"),
  p = require("path"),
  crypto = require("crypto"),
  { adapter } = require("./adapters"),
  { lower } = require("./discovery"),
  { xml, ini } = require("./formats");

const MAX = 8388608,
  KEEP_AUTO = 30,
  // "test" backups hold the full list from before a test. Pruning automatic
  // backups never touches them, so "Restore your list" always works.
  KEEP_TEST = 10;
const sha = (x) => crypto.createHash("sha256").update(x).digest("hex");

// One entry per game: how the file lists active mods, how an entry is matched to
// a scanned mod, and how a new list is written back.
const FORMATS = {
  1158310: {
    name: "dlc_load.json",
    note: "The Paradox Launcher rewrites this list from its playset when you press Play. Use Start without launcher to test the list ModScope applied.",
    parse(t) {
      let o = JSON.parse(t);
      if (!Array.isArray(o.enabled_mods))
        throw Error("dlc_load.json has no enabled_mods list");
      return o.enabled_mods.map(String);
    },
    key: (x) => lower(x).split("/").pop(),
    keys: (m) =>
      [
        m.external && p.basename(m.external),
        m.workshop && "ugc_" + m.workshop + ".mod",
      ].filter(Boolean),
    entry(m) {
      if (m.external) return "mod/" + p.basename(m.external);
      if (m.workshop) return "mod/ugc_" + m.workshop + ".mod";
      throw Error(m.name + " has no .mod file in the mod folder.");
    },
    write(t, list) {
      let o = JSON.parse(t);
      o.enabled_mods = list;
      return /\n/.test(t.trim())
        ? JSON.stringify(o, null, /\n( +|\t)/.exec(t)?.[1] || 4)
        : JSON.stringify(o);
    },
  },
  268500: {
    name: "XComModOptions.ini",
    note: "Start the game without the 2K launcher, or with Alternative Mod Launcher, so this list is used as written.",
    parse(t) {
      let active = [],
        found = false;
      for (let x of ini(t)) {
        if (
          lower(x.k) !== "activemods" ||
          lower(x.section) !== "engine.xcommodoptions"
        )
          continue;
        found = true;
        if (x.op === "!") active = [];
        else if (x.op === "-")
          active = active.filter((id) => lower(id) !== lower(x.v));
        else if (x.v && !active.some((id) => lower(id) === lower(x.v)))
          active.push(x.v);
      }
      if (!found && !/\[Engine\.XComModOptions\]/i.test(t))
        throw Error("No [Engine.XComModOptions] section");
      return active;
    },
    key: (x) => lower(x),
    keys: (m) => [m.id],
    entry: (m) => m.id,
    write(t, list) {
      let eol = t.includes("\r\n") ? "\r\n" : "\n",
        lines = t.split(/\r?\n/),
        quoted = /ActiveMods\s*=\s*"/i.test(t),
        out = [],
        at = -1,
        inside = false;
      for (let x of lines) {
        let s = x.trim();
        if (/^\[.*\]$/.test(s))
          inside = /^\[Engine\.XComModOptions\]$/i.test(s);
        // Only the mod options section is ours; other sections stay as written.
        if (inside && /^[+.!-]?ActiveMods\s*=/i.test(s)) {
          if (at < 0) at = out.length;
          continue;
        }
        out.push(x);
        if (at < 0 && inside && /^\[Engine\.XComModOptions\]$/i.test(s))
          at = out.length;
      }
      if (at < 0) throw Error("No [Engine.XComModOptions] section");
      out.splice(
        at,
        0,
        ...list.map((x) => "ActiveMods=" + (quoted ? '"' + x + '"' : x)),
      );
      return out.join(eol);
    },
  },
  294100: {
    name: "ModsConfig.xml",
    note: "Close RimWorld before applying. The game reads this list when it starts.",
    parse(t) {
      let o = xml(t).ModsConfigData;
      if (!o || !("activeMods" in o)) throw Error("No activeMods list");
      let li = o.activeMods?.li;
      return (li == null ? [] : Array.isArray(li) ? li : [li]).map((x) =>
        String(x).trim(),
      );
    },
    key: (x) => lower(x).replace(/_steam$/, ""),
    keys: (m) => [m.id],
    entry: (m) => lower(m.id),
    write(t, list) {
      let eol = t.includes("\r\n") ? "\r\n" : "\n",
        m = /([ \t]*)<activeMods\s*(?:\/>|>[\s\S]*?<\/activeMods>)/.exec(t);
      if (!m) throw Error("No activeMods list");
      let pad = m[1],
        inner = /\n([ \t]+)<li>/.exec(m[0])?.[1] || pad + "  ",
        esc = (x) =>
          x.replace(
            /[&<>]/g,
            (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c],
          );
      let block =
        pad +
        "<activeMods>" +
        list.map((x) => eol + inner + "<li>" + esc(x) + "</li>").join("") +
        eol +
        pad +
        "</activeMods>";
      return t.slice(0, m.index) + block + t.slice(m.index + m[0].length);
    },
  },
};

function target(g) {
  let f = FORMATS[g.id],
    file = adapter({ ...g, order: undefined }).configs[0];
  let reason = !f
    ? "Switching mods from ModScope works for Crusader Kings III, XCOM 2 and RimWorld. Backups still work."
    : !file
      ? "The game's user folder was not found. Set it in Settings."
      : !fs.existsSync(file)
        ? "No mod list yet. Start the game once, or enable a mod in its launcher."
        : "";
  return {
    file: file || "",
    exists: !!file && fs.existsSync(file),
    writable: !reason,
    reason,
    format: f?.name || (file ? p.basename(file) : ""),
    note: f?.note || "",
  };
}
function load(file) {
  let s = fs.lstatSync(file);
  if (!s.isFile() || s.size > MAX)
    throw Error("Not a regular file or too large: " + file);
  let buf = fs.readFileSync(file),
    text = buf.toString("utf8");
  return { buf, text: text.replace(/^\uFEFF/, ""), bom: text[0] === "\uFEFF" };
}
function store(data, g, file) {
  let dir = p.join(
    data,
    "modlists",
    String(g.id).replace(/\W/g, "") + "-" + sha(lower(file)).slice(0, 12),
  );
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
function backups(dir) {
  return fs
    .readdirSync(dir)
    .filter((x) => /^[\w-]+\.json$/.test(x))
    .map((x) => {
      try {
        let b = JSON.parse(fs.readFileSync(p.join(dir, x), "utf8"));
        return b.v === 1 && b.id + ".json" === x ? b : null;
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .sort((a, b) => b.time - a.time);
}
// Map list entries to scanned mods. An entry that matches no mod, or more than one,
// stays where it is in every list ModScope writes (DLC, Core, unindexed mods).
function resolve(g, mods, entries) {
  let f = FORMATS[g.id],
    index = new Map();
  if (!f) return entries.map(() => null);
  mods.forEach((m, i) => {
    if (m.missing) return;
    for (let k of f.keys(m).map(f.key)) {
      let set = index.get(k) || new Set();
      set.add(i);
      index.set(k, set);
    }
  });
  return entries.map((x) => {
    let set = index.get(f.key(x));
    return set?.size === 1 ? [...set][0] : null;
  });
}
function parse(g, text) {
  let f = FORMATS[g.id];
  if (!f) return null;
  try {
    return f.parse(text);
  } catch {
    return null;
  }
}
function summary(g, mods, b, current) {
  let names = (list) => list.map((x) => lower(x)),
    now = new Set(names(current || [])),
    then = new Set(names(b.entries || []));
  return {
    id: b.id,
    time: b.time,
    label: b.label,
    kind: b.kind,
    sha: b.sha,
    count: b.entries?.length ?? null,
    names: b.names || [],
    off: current ? [...now].filter((x) => !then.has(x)).length : null,
    on: current ? [...then].filter((x) => !now.has(x)).length : null,
    same: current != null && b.sha === current.sha,
  };
}

// Current list, its mapping to scanned mods and every saved backup.
function list(g, data, s) {
  let t = target(g),
    out = {
      ...t,
      sha: "",
      entries: [],
      mods: [],
      backups: [],
      error: "",
      direct: !!direct(g),
    };
  if (!t.file) return out;
  let dir = store(data, g, t.file),
    current = null;
  if (t.exists)
    try {
      let x = load(t.file);
      out.sha = sha(x.buf);
      out.entries = parse(g, x.text) || [];
      out.mods = resolve(g, s?.mods || [], out.entries);
      if (FORMATS[g.id] && !parse(g, x.text)) {
        out.writable = false;
        out.reason = out.error = "The mod list could not be read.";
      }
      current = Object.assign([...out.entries], { sha: out.sha });
    } catch (e) {
      out.error = e.message;
      out.writable = false;
      out.reason ||= e.message;
    }
  out.backups = backups(dir).map((b) => {
    let x = summary(g, s?.mods || [], b, current);
    x.same = b.sha === out.sha;
    return x;
  });
  return out;
}
function snapshot(g, data, s, label, kind = "manual") {
  let t = target(g);
  if (!t.exists) throw Error(t.reason || "No mod list to back up.");
  let x = load(t.file),
    hash = sha(x.buf),
    dir = store(data, g, t.file),
    all = backups(dir);
  // Repeated automatic backups of an unchanged list add nothing. A test backup
  // of an unchanged list still gets its own, unpruned, copy.
  if (kind === "auto" && all[0]?.sha === hash) return all[0];
  if (kind === "test" && all[0]?.sha === hash && all[0].kind === "test")
    return all[0];
  let entries = parse(g, x.text) || [],
    map = resolve(g, s?.mods || [], entries),
    time = Date.now(),
    b = {
      v: 1,
      id: time + "-" + crypto.randomBytes(3).toString("hex"),
      game: String(g.id),
      file: t.file,
      time,
      label: String(label || "").slice(0, 120) || "Backup",
      kind,
      sha: hash,
      text: x.buf.toString("base64"),
      entries,
      names: entries.map((e, i) => (map[i] == null ? e : s.mods[map[i]].name)),
    };
  fs.writeFileSync(p.join(dir, b.id + ".json"), JSON.stringify(b), {
    flag: "wx",
  });
  for (let [k, n] of [
    ["auto", KEEP_AUTO],
    ["test", KEEP_TEST],
  ])
    if (kind === k)
      for (let old of all.filter((y) => y.kind === k).slice(n - 1))
        fs.rmSync(p.join(dir, old.id + ".json"), { force: true });
  return b;
}
// A cancelled job can stop between the temp write and the rename; remove those
// leftovers (only ModScope's own "<file>.modscope-xxxxxx" names) next time.
function sweep(file) {
  let dir = p.dirname(file),
    base = p.basename(file) + ".modscope-";
  try {
    for (let x of fs.readdirSync(dir))
      if (x.startsWith(base) && /^[0-9a-f]{6}$/.test(x.slice(base.length)))
        fs.rmSync(p.join(dir, x), { force: true });
  } catch {}
}
// Replace the file only if it still matches what the user looked at.
function replace(file, base, bytes) {
  let now = sha(fs.readFileSync(file));
  if (base && now !== base)
    throw Error(
      "The mod list changed since ModScope last read it. Refresh and try again.",
    );
  sweep(file);
  let tmp = file + ".modscope-" + crypto.randomBytes(3).toString("hex");
  let fd = fs.openSync(tmp, "wx");
  try {
    fs.writeSync(fd, bytes);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  try {
    fs.renameSync(tmp, file);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
  if (sha(fs.readFileSync(file)) !== sha(bytes))
    throw Error("The mod list did not save correctly. Restore a backup.");
}
// Write a new enabled list. `ids` are indexes into s.mods in load order.
// `test` marks the first write of a test: its backup is the user's full list.
function apply(g, data, s, { ids, base, label, test }) {
  let t = target(g),
    f = FORMATS[g.id];
  if (!t.writable) throw Error(t.reason);
  if (!Array.isArray(ids) || ids.some((i) => !s.mods[i]))
    throw Error("Invalid mod selection");
  let x = load(t.file),
    entries = f.parse(x.text),
    map = resolve(g, s.mods, entries),
    raw = new Map();
  map.forEach((i, k) => i != null && !raw.has(i) && raw.set(i, entries[k]));
  // Built-in content (RimWorld Core and DLCs) is never switched off from here.
  let wanted = new Set(ids);
  for (let i of raw.keys())
    if (s.mods[i].builtin && !wanted.has(i))
      throw Error(
        s.mods[i].name +
          " is part of the game and stays on. Nothing was changed.",
      );
  let queue = ids.map((i) => raw.get(i) ?? f.entry(s.mods[i])),
    seen = new Set(),
    out = [];
  for (let [k, e] of entries.entries())
    if (map[k] == null) out.push(e);
    else if (queue.length) out.push(queue.shift());
  out.push(...queue);
  out = out.filter((e) => !seen.has(f.key(e)) && seen.add(f.key(e)));
  let text = f.write(x.text, out);
  if (JSON.stringify(f.parse(text)) !== JSON.stringify(out))
    throw Error("Could not build the new list safely. Nothing was changed.");
  let backup = snapshot(
      g,
      data,
      s,
      label || "Before test",
      test ? "test" : "auto",
    ),
    bytes = Buffer.from((x.bom ? "\uFEFF" : "") + text);
  replace(t.file, base || sha(x.buf), bytes);
  // The hash of the bytes on disk, BOM included, so it works as the next base.
  return { file: t.file, backup: backup.id, entries: out, sha: sha(bytes) };
}
function restore(g, data, s, { id, base }) {
  let t = target(g);
  if (!t.exists) throw Error(t.reason);
  let dir = store(data, g, t.file),
    b = backups(dir).find((x) => x.id === id);
  if (!b) throw Error("Backup not found");
  let bytes = Buffer.from(b.text, "base64");
  if (sha(bytes) !== b.sha) throw Error("This backup is damaged.");
  let x = load(t.file);
  if (sha(x.buf) === b.sha) return { file: t.file, unchanged: true };
  let before = snapshot(g, data, s, "Before restoring " + b.label, "auto");
  replace(t.file, base || sha(x.buf), bytes);
  return { file: t.file, backup: before.id, sha: b.sha };
}
function remove(g, data, id) {
  let t = target(g),
    dir = store(data, g, t.file);
  if (!/^[\w-]+$/.test(id)) throw Error("Invalid backup");
  fs.rmSync(p.join(dir, id + ".json"), { force: true });
  return true;
}
// Executable that starts the game without its launcher, relative to the game folder.
function direct(g) {
  let rel = {
    1158310: ["binaries/ck3.exe"],
    268500: [
      require("./adapters").wotcOf(g)
        ? "XCom2-WarOfTheChosen/Binaries/Win64/XCom2.exe"
        : "Binaries/Win64/XCom2.exe",
    ],
  }[g.id];
  if (!rel) return "";
  let f = p.join(g.dir, ...rel[0].split("/"));
  return fs.existsSync(f) ? f : "";
}
module.exports = {
  FORMATS,
  target,
  list,
  snapshot,
  apply,
  restore,
  remove,
  direct,
  resolve,
};
