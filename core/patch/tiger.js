// Optional ck3-tiger run on a built patch. ck3-tiger (github.com/amtep/tiger,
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
// Run ck3-tiger. Resolves to checks; never throws for a tool problem.
function run({ exe, game, patchDir, mods, timeout = 600000, spawner = spawn }) {
  return new Promise((resolve) => {
    const done = (ok, detail, skipped = false) =>
      resolve([{ name: "ck3-tiger", ok, skipped, detail }]);
    if (!exe || !fs.existsSync(exe))
      return done(false, "ck3-tiger was not found at " + exe, true);
    let dir = fs.mkdtempSync(p.join(os.tmpdir(), "modscope-tiger-"));
    let file = p.join(dir, "modscope.conf");
    let loads = (mods || []).filter(
      (m) => m.path && fs.existsSync(p.join(m.path, "descriptor.mod")),
    );
    fs.writeFileSync(file, conf(loads));
    let args = [
      ...(game ? ["--game", game] : []),
      "--config",
      file,
      "--json",
      "--no-color",
      p.join(patchDir, "descriptor.mod"),
    ];
    let out = "",
      err = "",
      child;
    try {
      child = spawner(exe, args, { windowsHide: true });
    } catch (e) {
      fs.rmSync(dir, { recursive: true, force: true });
      return done(false, "Could not start ck3-tiger: " + e.message, true);
    }
    let timer = setTimeout(() => child.kill(), timeout);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err = (err + d).slice(-4000)));
    child.on("error", (e) => {
      clearTimeout(timer);
      fs.rmSync(dir, { recursive: true, force: true });
      done(false, "Could not run ck3-tiger: " + e.message, true);
    });
    child.on("close", () => {
      clearTimeout(timer);
      fs.rmSync(dir, { recursive: true, force: true });
      let reports;
      try {
        reports = parse(out);
      } catch (e) {
        return done(
          false,
          "Could not read ck3-tiger output: " + (err.trim() || e.message),
          true,
        );
      }
      resolve(judge(reports, patchDir));
    });
  });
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
module.exports = { run, judge, conf, parse, HARD };
