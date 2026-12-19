// Log-based Optimise findings: repeated errors per mod (log spam) and load time
// measured from timestamps in game logs. Logs are only read.
const fs = require("fs"),
  p = require("path");

const STRONG = new Set(["Strong", "Moderate"]);
const SPAM = 25; // repeats of one message in one session before it counts as spam

// session: one Crash Diagnostics result (core/diagnostics.js diagnose()).
function spam(session, mods) {
  const cards = [],
    notes = [];
  if (!session?.groups?.length) {
    notes.push(
      "Log spam: no log has been read yet. Open Diagnose → Crashes and read the game's logs, then rerun.",
    );
    return { cards, notes };
  }
  const per = new Map();
  let unattributed = 0,
    loose = [],
    total = 0;
  for (const g of session.groups) {
    if (g.count < SPAM) continue;
    total += g.count;
    const ids = [
      ...new Set(
        (g.matches || [])
          .filter(
            (x) =>
              STRONG.has(x.strength) &&
              ["Enabled", "Unknown"].includes(x.activation),
          )
          .map((x) => x.i),
      ),
    ].filter((i) => mods[i]);
    // A message that names many mods says nothing about any one of them.
    if (!ids.length || ids.length > 3) {
      unattributed += g.count;
      loose.push(g);
      continue;
    }
    for (const i of ids) {
      let x = per.get(i);
      if (!x) per.set(i, (x = { i, count: 0, groups: [], shared: false }));
      x.count += g.count;
      x.groups.push(g);
      if (ids.length > 1) x.shared = true;
    }
  }
  for (const x of [...per.values()].sort((a, b) => b.count - a.count)) {
    const m = mods[x.i];
    x.groups.sort((a, b) => b.count - a.count);
    cards.push({
      kind: "spam",
      tone: x.count >= 1000 ? "suggestion" : "info",
      confidence: x.shared ? "Medium" : "High",
      title: x.count.toLocaleString("en") + " repeated log errors • " + m.name,
      mods: [x.i],
      why:
        "The game wrote the same error many times in one session and the message names " +
        m.name +
        (x.shared ? " (together with up to two other mods)" : "") +
        ". Writing thousands of errors costs real time while loading and playing, and usually means part of the mod is not working.",
      evidence: x.groups
        .slice(0, 6)
        .map(
          (g) =>
            "×" +
            g.count.toLocaleString("en") +
            " · " +
            String(g.key).slice(0, 180) +
            (g.first?.file ? " · " + p.basename(g.first.file) : ""),
        ),
      risk: "Check for an update or a compatibility patch from the author first. Disabling the mod removes its content, so test on a copied save.",
      undo: "Nothing changes until you act. If you disable it, enable it again in the launcher.",
      benefit: { count: x.count },
    });
  }
  if (unattributed)
    cards.push({
      kind: "spam",
      tone: "info",
      confidence: "Low",
      title:
        unattributed.toLocaleString("en") +
        " repeated log errors not linked to one mod",
      mods: [],
      why: "These repeated errors could not be tied to a single mod from the message text. They may come from the base game or from several mods at once.",
      evidence: loose
        .sort((a, b) => b.count - a.count)
        .slice(0, 6)
        .map(
          (g) =>
            "×" +
            g.count.toLocaleString("en") +
            " · " +
            String(g.key).slice(0, 180),
        ),
      risk: "Informational. Use Diagnose → Crashes to inspect each message.",
      undo: "Nothing to undo.",
      benefit: { count: unattributed },
    });
  if (!total)
    notes.push(
      "Log spam: no message repeated " +
        SPAM +
        " or more times in the last log read.",
    );
  return { cards, notes };
}

// Timestamp at the start of a log line: [hh:mm:ss(.fff)], an ISO date and time, or
// seconds since start as used by Unreal logs ([0012.34]).
const CLOCK =
  /^\[?(?:(\d{4})[-.](\d\d)[-.](\d\d)[ T-])?(\d\d)[:.](\d\d)[:.](\d\d)(?:[.,:](\d+))?Z?\]?/;
const RELATIVE = /^\[(\d{1,8}\.\d{1,4})\]/;

function seconds(line) {
  let r = line.match(RELATIVE);
  if (r) return { t: Number(r[1]), relative: true };
  let c = line.match(CLOCK);
  if (!c) return null;
  let t =
    Number(c[4]) * 3600 +
    Number(c[5]) * 60 +
    Number(c[6]) +
    (c[7] ? Number("0." + c[7]) : 0);
  if (c[1]) t += Date.UTC(+c[1], +c[2] - 1, +c[3]) / 1000;
  return { t, dated: !!c[1] };
}

// "Loading finished" markers. The first match after start ends the measurement.
// Each is shown to the user with the line it matched so a wrong match is visible.
const MARKERS = [
  [/\bXComShell\b/, "Main menu (XComShell) reached"],
  [
    /\b(?:loading (?:is )?(?:complete|completed|finished|done)|finished loading|load(?:ing)? finished|all mods loaded)\b/i,
    "Loading finished",
  ],
  [
    /\b(?:main ?menu|frontend)\b.*\b(?:loaded|ready|shown|open(?:ed)?|entered)\b/i,
    "Main menu shown",
  ],
  [/\bgame (?:is )?loaded\b/i, "Game loaded"],
];

const MAX = 64 * 1024 * 1024;

function measure(file) {
  let fd,
    modified = 0,
    text = "";
  try {
    const s = fs.statSync(file);
    if (!s.isFile()) return null;
    fd = fs.openSync(file, "r");
    const b = Buffer.alloc(Math.min(s.size, MAX));
    const n = fs.readSync(fd, b, 0, b.length, 0);
    text = b.subarray(0, n).toString("utf8");
    if (text.slice(0, 4096).includes("\0")) return null;
    modified = s.mtimeMs;
  } catch {
    return null;
  } finally {
    if (fd != null) fs.closeSync(fd);
  }
  let start = null,
    last = null,
    line = 0;
  for (const raw of text.split("\n")) {
    line++;
    const ts = seconds(raw.trim());
    if (!ts) continue;
    if (!start) start = ts;
    if (last && ts.t < last.t && !ts.relative && !ts.dated) ts.t += 86400; // past midnight
    last = ts;
    for (const [re, label] of MARKERS)
      if (re.test(raw)) {
        const d = ts.t - start.t;
        if (d < 0 || d > 6 * 3600) return null;
        return {
          file,
          seconds: Math.round(d * 10) / 10,
          marker: label,
          line,
          text: raw.trim().slice(0, 200),
          modified,
        };
      }
  }
  // Timestamps but no loading-finished marker: the launch stopped during
  // loading (a crash, or the game was closed) before the main menu.
  return start ? { file, unfinished: true, modified } : null;
}

function loadTimes(files = []) {
  const out = [];
  out.unfinished = [];
  for (const f of [...new Set(files)].slice(0, 50)) {
    const x = measure(f);
    if (x?.unfinished) out.unfinished.push(x);
    else if (x) out.push(x);
  }
  return out;
}

// The newest launch that stopped before the main menu, when it is newer
// than every measured one.
function stopped(times) {
  const u = [...(times.unfinished || [])].sort(
    (a, b) => b.modified - a.modified,
  )[0];
  if (!u || times.some((x) => x.modified >= u.modified)) return "";
  return (
    "Load time: the last launch (" +
    p.basename(u.file) +
    ", " +
    new Date(u.modified).toLocaleString() +
    ") never reached the main menu, so it most likely crashed or was closed while loading." +
    " Open Diagnose → Crashes to see why, then launch to the main menu and run this report again."
  );
}

function loadCard(times, history = [], gameId = "") {
  const crash = stopped(times);
  if (!times.length)
    return {
      notes: [
        crash ||
          "Load time: no log with both timestamps and a loading-finished marker was found." +
            (gameId === "294100"
              ? " RimWorld's Player.log has no timestamps, so it cannot be measured."
              : " Launch the game once to the main menu, then run this report again."),
      ],
      cards: [],
    };
  const seen = new Set(),
    rows = [];
  for (const x of [...times, ...history]) {
    const k = x.file + "|" + x.modified;
    if (seen.has(k)) continue;
    seen.add(k);
    rows.push(x);
  }
  rows.sort((a, b) => b.modified - a.modified);
  const now = rows[0];
  return {
    notes: crash ? [crash] : [],
    history: rows.slice(0, 20),
    cards: [
      {
        kind: "load-time",
        tone: "measured",
        confidence: "High",
        title: "Measured load time • " + now.seconds + " s",
        mods: [],
        why:
          "Time from the first timestamped line of " +
          p.basename(now.file) +
          " to the line marked “" +
          now.marker +
          "”. This is the only figure ModScope presents as a speed measurement. Compare sessions on the same computer after a change.",
        evidence: rows
          .slice(0, 8)
          .map(
            (x) =>
              x.seconds +
              " s · " +
              p.basename(x.file) +
              " · " +
              new Date(x.modified).toLocaleString() +
              " · line " +
              x.line +
              ": " +
              x.text,
          ),
        risk: "Measured. Disk cache, background programs and the first launch after an update all change this figure.",
        undo: "Nothing to undo.",
        benefit: { seconds: now.seconds },
      },
    ],
  };
}

module.exports = { spam, loadTimes, loadCard, measure, seconds, MARKERS, SPAM };
