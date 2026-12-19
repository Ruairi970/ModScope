// Split a measured launch into the game's own loading phases, read from its log,
// and say what limited each phase (core/launch/measure.js label()). Read-only.
//
// Crusader Kings III writes lines like "[18:02:11][D][pdx_data.cpp:123]: ..." to
// Documents/Paradox Interactive/Crusader Kings III/logs/debug.log. The phase
// markers below are the first line of each stage (from logs posted on the
// Paradox forum and a 128-mod launch). The log can stop early: it is capped at
// about 17 MB, and duplicate localisation warnings can fill it before the main
// menu. Time after its last line is reported as "after the log ended".
const fs = require("fs"),
  p = require("path");
const { mean, round, label } = require("./measure");

const CK3 = [
  [/Mounted Data:|Done enumerating/, "Mounting mods and listing files"],
  [/Starting checksum calculation/, "Checksum"],
  [/Database Node Init Time/, "Script database"],
  [/ThreadedInitTextureLookup/, "Texture lookup"],
  [/\[LoadAssetsGUI\]/, "Interface assets"],
  [/Setting idler 'Frontend'/, "Main menu"],
];
const MARKERS = { 1158310: CK3 };
const STAMP = /^\[(\d\d):(\d\d):(\d\d)\]/;
const MAX = 64 * 1024 * 1024;

// The log file a game writes during startup, or "".
function logFile(gameId, userDir) {
  if (String(gameId) === "1158310" && userDir)
    return p.join(userDir, "logs", "debug.log");
  return "";
}
function read(file) {
  try {
    let st = fs.statSync(file);
    if (!st.isFile()) return null;
    let fd = fs.openSync(file, "r");
    try {
      let b = Buffer.alloc(Math.min(st.size, MAX));
      let n = fs.readSync(fd, b, 0, b.length, 0);
      return { text: b.subarray(0, n).toString("utf8"), modified: st.mtimeMs };
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return null;
  }
}

// Marker times in seconds after `start` (epoch ms). Log clock times are local
// times on the day the run started; a time earlier than the start by more than
// 12 hours is taken to be after midnight.
function markers(text, start, list = CK3) {
  let day = new Date(start),
    found = new Map(),
    lines = 0,
    last = null,
    dupLoc = 0;
  for (let raw of text.split("\n")) {
    let m = raw.match(STAMP);
    if (!m) continue;
    lines++;
    if (raw.includes("defined in multiple files")) dupLoc++;
    let t =
      new Date(
        day.getFullYear(),
        day.getMonth(),
        day.getDate(),
        +m[1],
        +m[2],
        +m[3],
      ).getTime() - start;
    if (t < -12 * 3600e3) t += 86400e3;
    t /= 1000;
    last = t;
    for (let [re, name] of list)
      if (!found.has(name) && re.test(raw)) found.set(name, { name, t });
  }
  return {
    marks: [...found.values()].sort((a, b) => a.t - b.t),
    last,
    lines,
    dupLoc,
  };
}

// Phases for one run. `intervals` come from the Session; `end` is the time to the
// main menu (or the run's length). Returns null when the log does not belong to
// this run.
function phases({ text, start, intervals, end, gameId = "1158310" }) {
  let list = MARKERS[gameId];
  if (!list || !text) return null;
  let { marks, last, lines, dupLoc } = markers(text, start, list);
  // A log from an older launch starts long before (or after) this run.
  if (!marks.length || marks[0].t < -120 || marks[0].t > (end || 0) + 60)
    return null;
  let menu = marks.find((x) => x.name === "Main menu");
  let stop = menu ? menu.t : end;
  let cuts = [
    { name: "Starting the game", t: 0 },
    ...marks.filter((x) => x.name !== "Main menu" && x.t < stop),
  ];
  if (!menu && last != null && last < stop - 10)
    cuts.push({ name: "After the log ended", t: last });
  let out = [];
  for (let i = 0; i < cuts.length; i++) {
    let t0 = Math.max(0, cuts[i].t),
      t1 = i + 1 < cuts.length ? cuts[i + 1].t : stop;
    if (!(t1 > t0)) continue;
    let m = mean(intervals, t0, t1);
    out.push({
      name: cuts[i].name,
      start: Math.round(t0),
      seconds: Math.round(t1 - t0),
      ...(m ? round(m) : {}),
      label: m ? label(m) : null,
    });
  }
  return {
    phases: out,
    menuAt: menu ? Math.round(menu.t) : null,
    logLines: lines,
    dupLoc,
    logEnded: !menu && last != null ? Math.round(last) : null,
  };
}

// Read the game's log after a run and attach phases. Never throws.
function forRun({ gameId, userDir, start, intervals, end }) {
  try {
    let file = logFile(gameId, userDir);
    if (!file) return null;
    let x = read(file);
    if (!x || x.modified < start) return null;
    return phases({ text: x.text, start, intervals, end, gameId });
  } catch {
    return null;
  }
}
module.exports = { CK3, markers, phases, forRun, logFile };
