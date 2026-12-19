const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("fs"),
  os = require("os"),
  { join: j } = require("path");
const measure = require("../core/launch/measure"),
  { phases, markers } = require("../core/launch/phases"),
  compare = require("../core/launch/compare"),
  checks = require("../core/launch/checks");

// One sample every 2 s. `cores` game cores, `av` antivirus cores, `busy` share of
// time the drive was busy, `mbs` MB/s read.
function feeder(session, start = 0) {
  let t = start,
    cpu = 0,
    read = 0,
    avTicks = 0,
    avTs = 1e9,
    idle = 0,
    base = 1e9,
    rb = 0;
  return (cores, { av = 0, busy = 0, mbs = 0 } = {}) => {
    t += 2000;
    cpu += cores * 2e7;
    read += mbs * 2 * 1024 * 1024;
    avTicks += av * 2e7;
    avTs += 2e7;
    idle += (1 - busy) * 2e7;
    base += 2e7;
    rb += mbs * 2 * 1024 * 1024;
    return session.feed({
      t,
      pid: 9,
      commit: 8e9,
      ws: 4e9,
      read,
      cpu,
      av: avTicks,
      avTs,
      disks: [{ n: "Y:", idle, ts: base, rb, q: 0 }],
    });
  };
}

test("a launch is split into engine, disk and antivirus time", () => {
  let s = new measure.Session({ start: 0, startedBy: "direct", cores: 16 });
  let tick = feeder(s);
  for (let i = 0; i < 15; i++) tick(1, { busy: 0.9, mbs: 400 }); // 30 s disk
  for (let i = 0; i < 25; i++) tick(1.2, { av: 1, busy: 0.3, mbs: 190 }); // 50 s AV
  for (let i = 0; i < 50; i++) tick(3.5, { busy: 0.05, mbs: 5 }); // 100 s engine
  let done = false;
  for (let i = 0; i < 40 && !done; i++) done = tick(0.1);
  assert.ok(done);
  let r = s.result();
  assert.equal(r.ended, "idle");
  assert.equal(r.timeToIdle, 180);
  assert.equal(r.cores, 16);
  assert.ok(Math.abs(r.totals.disk - 30) <= 10, JSON.stringify(r.totals));
  assert.ok(Math.abs(r.totals.antivirus - 50) <= 10, JSON.stringify(r.totals));
  assert.ok(Math.abs(r.totals.engine - 100) <= 10, JSON.stringify(r.totals));
  let b = r.buckets.find((x) => x.t === 100);
  assert.equal(b.label, "engine");
  assert.equal(b.disk, 5);
  assert.equal(b.cpu, 3.5);
  // Older samples without antivirus or disk fields still measure (Lean textures).
  let old = new measure.Session({ start: 0 });
  old.feed({ t: 2000, pid: 1, commit: 1, ws: 1, read: 0, cpu: 0 });
  old.feed({ t: 4000, pid: 1, commit: 1, ws: 1, read: 0, cpu: 4e7 });
  assert.equal(old.result().buckets[0].label, "engine");
  assert.equal(old.result().buckets[0].av, null);
});

test("labels follow the measured thresholds", () => {
  assert.equal(measure.label({ cpu: 1, av: 1, disk: 0.3 }), "antivirus");
  assert.equal(measure.label({ cpu: 4, av: 0.6, disk: 0.1 }), "engine");
  assert.equal(measure.label({ cpu: 0.5, disk: 0.8 }), "disk");
  assert.equal(measure.label({ cpu: 0.5, read: 200 }), "disk");
  assert.equal(measure.label({ cpu: 3.5, disk: 0.05 }), "engine");
  assert.equal(measure.label({ cpu: 0.1, disk: 0 }), "waiting");
  assert.equal(measure.label({ cpu: 0.5, disk: 0.3 }), "light");
});

test("the sampler script quotes the program and keeps only drive letters", () => {
  let x = measure.script({
    exe: "ck3.exe",
    drives: ["y:", "Z:\\x", "1", "$(bad)"],
  });
  assert.match(x, /\$exe='ck3\.exe'/);
  assert.match(x, /\$drives=@\('Y:','Z:'\)/);
  assert.ok(!x.includes("bad"));
  assert.match(x, /MsMpEng/);
  assert.match(x, /PercentIdleTime_Base/);
  assert.equal(measure.exeOf("294100"), "RimWorldWin64.exe");
  assert.equal(measure.exeOf("1", "evil'; rm.exe"), "ck3.exe");
  assert.throws(() => measure.sample({ platform: "linux" }), /Windows/);
});

function log(start, lines) {
  return lines
    .map(([sec, text]) => {
      let d = new Date(start + sec * 1000);
      let hh = String(d.getHours()).padStart(2, "0"),
        mm = String(d.getMinutes()).padStart(2, "0"),
        ss = String(d.getSeconds()).padStart(2, "0");
      return `[${hh}:${mm}:${ss}][D][file.cpp:1]: ${text}`;
    })
    .join("\n");
}

test("CK3 debug.log splits a run into phases with a limit each", () => {
  let start = new Date(2026, 11, 19, 18, 0, 0).getTime();
  let s = new measure.Session({ start, startedBy: "direct" });
  let tick = feeder(s, start);
  for (let i = 0; i < 20; i++) tick(1.2, { av: 1, busy: 0.3, mbs: 190 }); // 0-40
  for (let i = 0; i < 40; i++) tick(3.5, { busy: 0.05 }); // 40-120
  let text = log(start, [
    [2, "Mounted Data: mod A"],
    [3, "Done enumerating 'common'"],
    [40, "Database Node Init Time: Traits - 10 ms"],
    [90, "ThreadedInitTextureLookup found 100 files"],
    [100, "Key 'x' defined in multiple files"],
    [120, "Setting idler 'Frontend'"],
  ]);
  let r = phases({
    text,
    start,
    intervals: s.intervals,
    end: 200,
  });
  assert.equal(r.menuAt, 120);
  assert.deepEqual(
    r.phases.map((x) => [x.name, x.seconds, x.label]),
    [
      ["Starting the game", 2, null], // before the second sample
      ["Mounting mods and listing files", 38, "antivirus"],
      ["Script database", 50, "engine"],
      ["Texture lookup", 30, "engine"],
    ],
  );
  assert.equal(r.dupLoc, 1);
  // A log that stops early leaves one "after the log ended" stretch.
  let cut = phases({
    text: log(start, [
      [2, "Mounted Data: mod A"],
      [40, "Database Node Init Time: x"],
      [60, "Key 'x' defined in multiple files"],
    ]),
    start,
    intervals: s.intervals,
    end: 120,
  });
  assert.equal(cut.menuAt, null);
  assert.equal(cut.logEnded, 60);
  assert.equal(cut.phases.at(-1).name, "After the log ended");
  assert.equal(cut.phases.at(-1).seconds, 60);
  // A log from another launch is not used.
  assert.equal(
    phases({
      text: log(start - 3 * 3600e3, [[0, "Mounted Data: x"]]),
      start,
      intervals: s.intervals,
      end: 120,
    }),
    null,
  );
  // Past midnight.
  let late = new Date(2026, 11, 19, 23, 59, 50).getTime();
  let m = markers(log(late, [[20, "Mounted Data: x"]]), late);
  assert.equal(m.marks[0].t, 20);
});

test("launches compare by median against the run-to-run spread", () => {
  let run = (label, menuAt, engine) => ({
    label,
    menuAt,
    totals: { engine, disk: 0, antivirus: menuAt - engine },
  });
  let runs = [
    run("baseline", 800, 400),
    run("baseline", 820, 400),
    run("exclusion", 700, 400),
    run("exclusion", 690, 400),
  ];
  let c = compare.compare(runs, "exclusion", "baseline");
  assert.equal(c.verdict, "faster");
  assert.equal(c.diff, -115);
  assert.deepEqual(c.where, [["antivirus", -115]]);
  runs.push(run("noise", 805, 400), run("noise", 830, 400));
  assert.equal(
    compare.compare(runs, "noise", "baseline").verdict,
    "no clear difference",
  );
  assert.equal(
    compare.compare([run("a", 1, 1)], "a", "baseline").verdict,
    "need more runs",
  );
  let seg = compare.segments([
    { t: 0, label: "disk", cpu: 1, read: 100, av: null, disk: 80 },
    { t: 10, label: "disk", cpu: 1, read: 300, av: null, disk: 90 },
    { t: 20, label: "engine", cpu: 4, read: 1, av: null, disk: 5 },
  ]);
  assert.deepEqual(
    seg.map((x) => [x.label, x.start, x.seconds, x.read]),
    [
      ["disk", 0, 20, 200],
      ["engine", 20, 10, 1],
    ],
  );
});

const EXE =
  "Y:\\SteamLibrary\\steamapps\\common\\Crusader Kings III\\binaries\\ck3.exe";
const CTX = {
  game: "1158310",
  dir: "Y:\\SteamLibrary\\steamapps\\common\\Crusader Kings III",
  exe: EXE,
  userDir: "X:\\Users\\me\\Documents\\Paradox Interactive\\Crusader Kings III",
  modDrives: { Y: 120, Z: 8 },
  run: {
    label: "baseline",
    timeToIdle: 800,
    commitPeak: 40 * 1024 ** 3,
    totals: { engine: 400, disk: 50, antivirus: 250, waiting: 0, light: 100 },
  },
};

test("checks suggest a Defender process exclusion with an exact undo", () => {
  let cards = checks.cards(
    {
      defender: { on: true, mode: "Normal" },
      exclusions: {
        process: ["N/A: Must be an administrator to view exclusions"],
        path: [],
      },
    },
    CTX,
  );
  let d = cards.find((c) => c.id === "defender");
  assert.equal(d.tone, "warning"); // 250 of 800 s was antivirus
  assert.match(d.why, /hides the current exclusions/);
  assert.equal(
    d.fixes[0].command,
    "Add-MpPreference -ExclusionProcess '" + EXE + "'",
  );
  assert.equal(
    d.fixes[0].undo,
    "Remove-MpPreference -ExclusionProcess '" + EXE + "'",
  );
  assert.equal(d.fixes[0].admin, true);
  // A single quote in the path is doubled for PowerShell.
  let q = checks.cards(
    { defender: { on: true } },
    { ...CTX, exe: "C:\\Games\\O'Brien\\ck3.exe", run: null },
  );
  assert.match(q[0].fixes[0].command, /'C:\\Games\\O''Brien\\ck3\.exe'$/);
  assert.equal(q[0].tone, "suggestion");
  // Already excluded: OK, no fix.
  let ok = checks.cards(
    { defender: { on: true }, exclusions: { process: [EXE.toUpperCase()] } },
    CTX,
  );
  assert.equal(ok[0].tone, "ok");
  assert.equal(ok[0].fixes.length, 0);
  // Fixes are looked up by id, and the encoded command decodes back.
  let f = checks.command(cards, "defender-add");
  assert.equal(f.run, d.fixes[0].command);
  let args = checks.launchArgs(f.run, true);
  let outer = Buffer.from(args.at(-1), "base64").toString("utf16le");
  assert.match(outer, /Start-Process powershell\.exe -Verb RunAs -Wait/);
  let inner = outer.match(/'-EncodedCommand','([A-Za-z0-9+/=]+)'/)[1];
  assert.equal(
    Buffer.from(inner, "base64").toString("utf16le"),
    f.run + "; exit $LASTEXITCODE",
  );
  assert.equal(checks.command(cards, "nope"), null);
});

test("checks cover drives, memory, power, OneDrive and saves", () => {
  let cards = checks.cards(
    {
      defender: { on: false },
      av: ["Windows Defender", "ESET Security"],
      drives: {
        Y: { media: "SSD", bus: "SATA", free: 100 * 1024 ** 3 },
        Z: { media: "SSD", bus: "NVMe" },
        X: { media: "Unspecified", bus: "Spaces" },
      },
      commitLimit: 42 * 1024 ** 3,
      ram: 32 * 1024 ** 3,
      pagefiles: [{ name: "X:\\pagefile.sys", mb: 8192 }],
      power:
        "Power Scheme GUID: a1841308-3541-4fab-bc81-f71556f20b4a  (Power saver)",
      hvci: true,
      gameMode: 0,
    },
    {
      ...CTX,
      userDir:
        "C:\\Users\\me\\OneDrive\\Documents\\Paradox Interactive\\Crusader Kings III",
    },
    { saves: { dir: "x", files: 500, bytes: 9 * 1024 ** 3 } },
  );
  let by = (id) => cards.find((c) => c.id === id);
  assert.equal(by("defender"), undefined);
  assert.match(by("antivirus-other").title, /ESET/);
  assert.equal(by("drives").tone, "ok"); // C: unknown, Y/Z SSD
  assert.equal(by("commit").tone, "warning"); // 40 of 42 GB
  assert.equal(by("pagefile-drive").tone, "suggestion");
  assert.equal(
    by("power").fixes[0].command,
    "powercfg /setactive " + checks.POWER.balanced,
  );
  assert.equal(
    by("power").fixes[0].undo,
    "powercfg /setactive a1841308-3541-4fab-bc81-f71556f20b4a",
  );
  assert.equal(by("hvci").tone, "info");
  assert.ok(!by("hvci").fixes.length, "never offers to turn security off");
  assert.ok(by("gamemode"));
  assert.ok(by("engine")); // 400 of 800 s
  assert.equal(by("onedrive").tone, "suggestion");
  assert.match(by("saves").title, /500 saves/);
  // A slow game drive becomes a warning when disk time was measured.
  let slow = checks.cards(
    { drives: { Y: { media: "HDD", bus: "SATA" } } },
    { ...CTX, run: { ...CTX.run, totals: { disk: 200 } } },
  );
  assert.equal(slow.find((c) => c.id === "drives").tone, "warning");
});

test("check context, probe and the change log", () => {
  let ctx = checks.context({
    g: { id: "1158310", dir: "Y:\\Games\\CK3" },
    s: {
      userDir: "X:\\Docs\\CK3",
      mods: [
        { path: "Y:\\ws\\1", enabled: true },
        { path: "Z:\\mods\\2", enabled: true },
        { path: "W:\\off", enabled: false },
      ],
    },
    exe: EXE,
    runs: [{ game: "268500" }, { game: "1158310", label: "mine" }],
  });
  assert.deepEqual(ctx.letters, ["Y", "X", "Z"]);
  assert.deepEqual(ctx.modDrives, { Y: 1, Z: 1 });
  assert.equal(ctx.run.label, "mine");
  let p = checks.probe(["Y", "x;bad", "Z"]);
  assert.match(p, /@\('Y','Z'\)/);
  assert.ok(!p.includes("bad"));
  let data = fs.mkdtempSync(j(os.tmpdir(), "launch-"));
  checks.record(data, { id: "power-balanced", ok: true, revert: "x" });
  assert.equal(checks.changes(data)[0].id, "power-balanced");
  let saves = j(data, "user", "save games");
  fs.mkdirSync(saves, { recursive: true });
  fs.writeFileSync(j(saves, "a.ck3"), "12345");
  assert.deepEqual(checks.saves("1158310", j(data, "user")), {
    dir: saves,
    files: 1,
    bytes: 5,
  });
});
