// Optional ck3-tiger runs, on a built patch or on the whole mod list. ck3-tiger (github.com/amtep/tiger,
// GPL-3.0) is the community validator for CK3 mods. ModScope never downloads it:
// the user points ModScope at their own ck3-tiger executable (release v1.19.0
// matches CK3 1.19). ModScope runs it read-only:
//   ck3-tiger --game <game folder> --config <conf> --json --no-color <descriptor.mod>
// where the conf loads every enabled mod first (load_mod = { modfile = ... }),
// so the patch is checked in the context of the playset, and only reports about
// the patch's own files are shown (show_loaded_mods = no) [tiger ck3-tiger.conf,
// tiger-bin-shared/src/tiger.rs, report/writer_json.rs].
//
// Policy: reports about broken structure in the patch (parse errors, brace
// errors, encoding, file names, fatal) fail the build. Everything else is
// advice: text the patch copies verbatim from a mod carries that mod's own
// warnings, which the patch neither adds nor fixes.
const fs = require("fs"),
  os = require("os"),
  p = require("path");
const { spawn } = require("child_process");

const HARD = new Set(["parse-error", "brace-error", "encoding", "filename"]);
const q = (x) => '"' + String(x).replace(/\\/g, "/").replace(/"/g, "") + '"';
function conf(mods) {
  return (
    "# Written by ModScope for one ck3-tiger run on a compatibility patch.\n" +
    "show_vanilla = no\nshow_loaded_mods = no\n" +
    mods
      .map(
        (m, n) =>
          "load_mod = {\n\tlabel = " +
          q("M" + (n + 1)) +
          "\n\tmodfile = " +
          q(p.join(m.path, "descriptor.mod")) +
          "\n}\n",
      )
      .join("")
  );
}
function parse(out) {
  let start = out.indexOf("[");
  if (start < 0) return [];
  let list = JSON.parse(out.slice(start, out.lastIndexOf("]") + 1));
  return Array.isArray(list) ? list : [];
}
// Start ck3-tiger with a generated config that loads `mods` first, checking
// `target` (a mod folder). Resolves to { reports } or { problem }; never throws
// for a tool problem.
function exec({ exe, game, target, mods, timeout, spawner, conf: text }) {
  return new Promise((resolve) => {
    if (!exe || !fs.existsSync(exe))
      return resolve({ problem: "ck3-tiger was not found at " + exe });
    let dir = fs.mkdtempSync(p.join(os.tmpdir(), "modscope-tiger-"));
    let file = p.join(dir, "modscope.conf");
    let loads = (mods || []).filter(
      (m) => m.path && fs.existsSync(p.join(m.path, "descriptor.mod")),
    );
    fs.writeFileSync(file, (text || conf)(loads));
    let args = [
      ...(game ? ["--game", game] : []),
      "--config",
      file,
      "--json",
      "--no-color",
      p.join(target, "descriptor.mod"),
    ];
    let out = "",
      err = "",
      child,
      settled = false;
    const finish = (x) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fs.rmSync(dir, { recursive: true, force: true });
      resolve(x);
    };
    let timer;
    try {
      child = spawner(exe, args, { windowsHide: true });
    } catch (e) {
      return finish({ problem: "Could not start ck3-tiger: " + e.message });
    }
    timer = setTimeout(() => child.kill(), timeout);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err = (err + d).slice(-4000)));
    child.on("error", (e) =>
      finish({ problem: "Could not run ck3-tiger: " + e.message }),
    );
    child.on("close", () => {
      try {
        finish({ reports: parse(out) });
      } catch (e) {
        finish({
          problem:
            "Could not read ck3-tiger output: " + (err.trim() || e.message),
        });
      }
    });
  });
}
// Run ck3-tiger on a built patch. Resolves to checks; never throws for a tool problem.
async function run({
  exe,
  game,
  patchDir,
  mods,
  timeout = 600000,
  spawner = spawn,
}) {
  let r = await exec({ exe, game, target: patchDir, mods, timeout, spawner });
  if (r.problem)
    return [{ name: "ck3-tiger", ok: false, skipped: true, detail: r.problem }];
  return judge(r.reports, patchDir);
}
// Whole mod list: the last mod in load order is checked with every earlier mod
// loaded first, and reports from every mod are kept (show_loaded_mods = yes).
// Each report is credited to the mod whose folder holds its first location.
const SEVERITIES = ["fatal", "error", "warning", "untidy", "tips"];
function attribute(reports, mods) {
  const roots = mods
    .map((m, n) => ({ n, root: p.resolve(m.path) + p.sep }))
    .sort((a, b) => b.root.length - a.root.length);
  const per = mods.map(() => ({ counts: {}, keys: {}, reports: [] }));
  let vanilla = 0,
    total = 0;
  for (const r of reports) {
    total++;
    const full = r.locations?.[0]?.fullpath;
    const hit = full && roots.find((x) => p.resolve(full).startsWith(x.root));
    if (!hit) {
      vanilla++;
      continue;
    }
    const x = per[hit.n];
    x.counts[r.severity] = (x.counts[r.severity] || 0) + 1;
    x.keys[r.key] = (x.keys[r.key] || 0) + 1;
    if (x.reports.length < 200)
      x.reports.push({
        severity: r.severity,
        confidence: r.confidence,
        key: r.key,
        message: r.message,
        info: r.info,
        path: r.locations[0].path,
        line: r.locations[0].linenr ?? null,
      });
  }
  const rank = (c) => SEVERITIES.map((s) => -(c[s] || 0));
  const mine = per
    .map((x, n) => ({
      ...mods[n],
      ...x,
      total: Object.values(x.counts).reduce((a, b) => a + b, 0),
    }))
    .filter((x) => x.total)
    .sort((a, b) => {
      const x = rank(a.counts),
        y = rank(b.counts);
      for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i];
      return 0;
    });
  return { total, outside: vanilla, mods: mine };
}
async function playset({
  exe,
  game,
  mods,
  timeout = 1200000,
  spawner = spawn,
}) {
  const list = (mods || []).filter(
    (m) => m.path && fs.existsSync(p.join(m.path, "descriptor.mod")),
  );
  if (!list.length)
    return {
      ok: false,
      problem: "No enabled mods with a descriptor.mod to check.",
    };
  const target = list.at(-1);
  const r = await exec({
    exe,
    game,
    target: target.path,
    mods: list.slice(0, -1),
    timeout,
    spawner,
    conf: (loads) =>
      conf(loads).replace("show_loaded_mods = no", "show_loaded_mods = yes"),
  });
  if (r.problem) return { ok: false, problem: r.problem };
  return { ok: true, checked: list.length, ...attribute(r.reports, list) };
}
const inPatch = (r, dir) =>
  (r.locations || []).some(
    (l) => l.fullpath && p.resolve(l.fullpath).startsWith(p.resolve(dir)),
  );
function judge(reports, patchDir) {
  let mine = reports.filter((r) => inPatch(r, patchDir));
  let hard = mine.filter((r) => HARD.has(r.key) || r.severity === "fatal");
  let soft = mine.filter((r) => !hard.includes(r));
  const line = (r) =>
    r.severity +
    " " +
    r.key +
    ": " +
    r.message +
    (r.locations?.[0]
      ? " (" + r.locations[0].path + ":" + (r.locations[0].linenr ?? "") + ")"
      : "");
  return [
    {
      name: "ck3-tiger",
      ok: !hard.length,
      detail: hard.length
        ? hard.slice(0, 8).map(line).join("; ")
        : "No structural problems in the patch's files." +
          (soft.length
            ? " " +
              soft.length +
              " other reports (copied mod text carries its own warnings): " +
              soft.slice(0, 5).map(line).join("; ")
            : ""),
    },
  ];
}
module.exports = { run, judge, conf, parse, playset, attribute, HARD };
