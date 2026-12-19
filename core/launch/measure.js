// Measure a game launch on Windows. A PowerShell loop samples the game process
// every 2 s (commit, working set, bytes read, CPU time), the CPU time of antivirus
// processes, and the read rate and idle time of the drives the game reads from.
// The run ends when the game's CPU stays idle for 60 s (the main menu), when the
// game exits, or on the user's stop. Read-only: it never touches game or mod files.
// Every counter used here is a WMI class whose name is the same in every Windows
// language (typeperf and Get-Counter paths are translated, so they are avoided).
const fs = require("fs"),
  p = require("path");

// Processes whose CPU time counts as antivirus scanning. Instance names as WMI's
// process performance class lists them (file name without ".exe").
const AV = [
  "MsMpEng", // Microsoft Defender
  "MpDefenderCoreService",
  "NisSrv",
  "avp", // Kaspersky
  "bdservicehost", // Bitdefender
  "ekrn", // ESET
  "AvastSvc",
  "AVGSvc",
  "mcshield", // McAfee
  "ccSvcHst", // Norton
  "NortonSecurity",
  "SophosFileScanner",
  "SentinelAgent",
  "CSFalconService",
  "MBAMService", // Malwarebytes
];
// The game's own process, by game id. Unknown games pass exe explicitly.
const EXES = {
  1158310: "ck3.exe",
  268500: "XCom2.exe",
  294100: "RimWorldWin64.exe",
};
const exeOf = (id, exe) =>
  /^[\w .()-]{1,64}\.exe$/i.test(String(exe || ""))
    ? String(exe)
    : EXES[id] || "ck3.exe";
const quote = (x) => "'" + String(x).replaceAll("'", "''") + "'";

// PowerShell source for one sampling loop. `drives` are letters like "Y:".
function script({ exe = "ck3.exe", drives = [] } = {}) {
  let letters = [
    ...new Set(
      drives
        .map((x) => String(x).slice(0, 1).toUpperCase())
        .filter((x) => /^[A-Z]$/.test(x)),
    ),
  ].map((x) => x + ":");
  let avFilter = AV.map((n) => "Name='" + n + "'").join(" OR ");
  return [
    "$ErrorActionPreference='SilentlyContinue'",
    "$exe=" + quote(exe),
    "$drives=@(" + letters.map(quote).join(",") + ")",
    "while ($true) {",
    "  $t = [DateTimeOffset]::Now.ToUnixTimeMilliseconds()",
    "  $x = Get-CimInstance Win32_Process -Filter \"Name='$exe'\" | Select-Object -First 1",
    "  $av = 0; $avTs = 0",
    '  foreach ($a in Get-CimInstance Win32_PerfRawData_PerfProc_Process -Filter "' +
      avFilter +
      '") { $av += [double]$a.PercentProcessorTime; $avTs = $a.Timestamp_Sys100NS }',
    "  $dk = @()",
    "  foreach ($d in $drives) {",
    "    $q = Get-CimInstance Win32_PerfRawData_PerfDisk_LogicalDisk -Filter \"Name='$d'\"",
    "    if ($q) { $dk += '{\"n\":\"' + $d + '\",\"idle\":' + $q.PercentIdleTime + ',\"ts\":' + $q.PercentIdleTime_Base + ',\"rb\":' + $q.DiskReadBytesPersec + ',\"q\":' + $q.CurrentDiskQueueLength + '}' }",
    "  }",
    "  $extra = ',\"av\":' + $av + ',\"avTs\":' + $avTs + ',\"disks\":[' + ($dk -join ',') + ']'",
    "  if ($x) { '{\"t\":' + $t + ',\"pid\":' + $x.ProcessId + ',\"commit\":' + $x.PrivatePageCount + ',\"ws\":' + $x.WorkingSetSize + ',\"read\":' + $x.ReadTransferCount + ',\"cpu\":' + ($x.KernelModeTime + $x.UserModeTime) + $extra + '}' }",
    "  else { '{\"t\":' + $t + ',\"none\":true' + $extra + '}' }",
    "  Start-Sleep -Seconds 2",
    "}",
  ].join("\n");
}
const SCRIPT = script();

const DEFAULTS = {
  idleSeconds: 60,
  // Below this share of one core the game counts as idle (main menu).
  idleCpu: 0.35,
  // Give up after this long with no process, and after this long in total.
  waitSeconds: 600,
  maxSeconds: 2700,
  // Width of the stored activity buckets.
  bucket: 10,
};
const MB = 1024 * 1024;
const r1 = (x) => (x == null ? null : Math.round(x * 10) / 10);

// Turns samples into a run. feed() returns true when the run should end.
class Session {
  constructor({
    label = "Launch",
    startedBy = "wait",
    start = Date.now(),
    game = "",
    exe = "",
    cores = 0,
    ...o
  } = {}) {
    this.o = { ...DEFAULTS, ...o };
    this.label = String(label).slice(0, 80);
    this.startedBy = startedBy;
    this.start = start;
    this.game = String(game || "");
    this.exe = String(exe || "");
    this.cores = Number(cores) || 0;
    this.seen = null;
    this.prev = null;
    this.idleFrom = null;
    this.peak = { commit: 0, ws: 0 };
    this.read = 0;
    this.cpu = 0;
    this.series = [];
    // One entry per interval between two samples of the running game.
    this.intervals = [];
    this.ended = null;
    this.pid = null;
  }
  feed(x) {
    if (this.ended) return true;
    let elapsed = (x.t - this.start) / 1000;
    if (x.none || x.commit == null) {
      if (this.seen) return this.end("exited", x.t);
      if (elapsed > this.o.waitSeconds) return this.end("no game", x.t);
      this.prev = null;
      this.last = x;
      return false;
    }
    if (this.pid && x.pid !== this.pid) return this.end("exited", x.t);
    if (!this.seen) {
      this.seen = x.t;
      this.pid = x.pid;
      if (this.startedBy === "wait") this.start = x.t;
    }
    this.peak.commit = Math.max(this.peak.commit, Number(x.commit));
    this.peak.ws = Math.max(this.peak.ws, Number(x.ws));
    this.read = Math.max(this.read, Number(x.read));
    this.cpu = Number(x.cpu) / 1e7;
    this.series.push([
      Math.round((x.t - this.start) / 1000),
      Number(x.commit),
      Number(x.ws),
    ]);
    if (this.prev) {
      let dt = (x.t - this.prev.t) / 1000,
        used = (Number(x.cpu) - Number(this.prev.cpu)) / 1e7;
      if (dt > 0) this.intervals.push(interval(this.prev, x, this.start));
      if (dt > 0 && used / dt < this.o.idleCpu) this.idleFrom ??= this.prev.t;
      else this.idleFrom = null;
      if (this.idleFrom && (x.t - this.idleFrom) / 1000 >= this.o.idleSeconds) {
        this.prev = x;
        return this.end("idle", x.t);
      }
    }
    this.prev = x;
    if (elapsed > this.o.maxSeconds) return this.end("timeout", x.t);
    return false;
  }
  end(why, t = Date.now()) {
    this.ended ??= { why, t };
    return true;
  }
  live() {
    let last = this.intervals.at(-1);
    return {
      label: this.label,
      running: !this.ended,
      found: !!this.seen,
      exe: this.exe,
      elapsed: Math.round(((this.prev?.t || Date.now()) - this.start) / 1000),
      commitPeak: this.peak.commit,
      read: this.read,
      cpu: last ? r1(last.cpu) : null,
      av: last ? r1(last.av) : null,
      idle: this.idleFrom
        ? Math.round(((this.prev?.t || 0) - this.idleFrom) / 1000)
        : 0,
    };
  }
  // `extra` lets the caller attach log phases (core/launch/phases.js).
  result(extra = {}) {
    let why = this.ended?.why || "stopped";
    // Downsample to at most 300 points for the stored chart.
    let step = Math.max(1, Math.ceil(this.series.length / 300));
    let timeToIdle =
      why === "idle" && this.idleFrom
        ? Math.round((this.idleFrom - this.start) / 1000)
        : null;
    let { buckets, totals } = activity(this.intervals, {
      bucket: this.o.bucket,
      until: timeToIdle,
      cores: this.cores,
    });
    return {
      id: String(this.start) + "-" + Math.random().toString(36).slice(2, 6),
      label: this.label,
      time: this.start,
      game: this.game,
      exe: this.exe,
      startedBy: this.startedBy,
      ended: why,
      timeToIdle,
      duration: Math.round(((this.ended?.t || Date.now()) - this.start) / 1000),
      commitPeak: this.peak.commit,
      wsPeak: this.peak.ws,
      read: this.read,
      cpuSeconds: Math.round(this.cpu),
      cores: this.cores,
      samples: this.series.length,
      series: this.series.filter((_, i) => i % step === 0),
      buckets,
      totals,
      settings: { idleSeconds: this.o.idleSeconds, idleCpu: this.o.idleCpu },
      ...extra,
    };
  }
}

// One interval between two samples: average game cores, game read MB/s, antivirus
// cores, and per measured drive its read MB/s and busy share.
function interval(a, b, start) {
  let dt = (b.t - a.t) / 1000;
  let out = {
    t0: (a.t - start) / 1000,
    t1: (b.t - start) / 1000,
    cpu: Math.max(0, (Number(b.cpu) - Number(a.cpu)) / 1e7 / dt),
    read: Math.max(0, (Number(b.read) - Number(a.read)) / MB / dt),
    av: null,
    disk: null,
    diskRead: null,
  };
  if (b.av != null && a.av != null && b.avTs > a.avTs)
    out.av = Math.max(0, (b.av - a.av) / (b.avTs - a.avTs));
  // Busiest measured drive wins: that is the one the game waits on.
  let before = new Map((a.disks || []).map((d) => [d.n, d]));
  for (let d of b.disks || []) {
    let o = before.get(d.n);
    if (!o || !(d.ts > o.ts)) continue;
    let idle = Math.min(1, Math.max(0, (d.idle - o.idle) / (d.ts - o.ts))),
      busy = 1 - idle,
      rb = Math.max(0, (d.rb - o.rb) / MB / dt);
    if (out.disk == null || busy > out.disk) out.disk = busy;
    out.diskRead = Math.max(out.diskRead || 0, rb);
  }
  return out;
}

// What limits the game in one stretch of time. Thresholds come from the PC
// measurement of a 128-mod CK3 list: script and texture phases ran 3-4 cores
// flat out with the SSD 92-97 % idle; the disk-heavy phase read 160-215 MB/s
// with Defender at 0.8-1.2 cores.
const LABELS = {
  engine: "Engine (CPU)",
  disk: "Disk",
  antivirus: "Antivirus",
  waiting: "Waiting",
  light: "Light load",
};
function label({ cpu = 0, av = null, disk = null, read = 0 }) {
  let diskBusy = disk != null ? disk >= 0.6 : read >= 150;
  if (av != null && av >= 0.5 && av >= 0.3 * cpu) return "antivirus";
  if (diskBusy) return "disk";
  if (cpu >= 0.8) return "engine";
  if (cpu < 0.35 && (disk == null || disk < 0.2)) return "waiting";
  return "light";
}
// Average intervals over [t0, t1).
function mean(intervals, t0, t1) {
  let w = 0,
    acc = { cpu: 0, read: 0, av: 0, disk: 0, diskRead: 0 },
    has = { av: 0, disk: 0, diskRead: 0 },
    peakCpu = 0;
  for (let x of intervals) {
    let o = Math.min(t1, x.t1) - Math.max(t0, x.t0);
    if (o <= 0) continue;
    w += o;
    peakCpu = Math.max(peakCpu, x.cpu);
    acc.cpu += x.cpu * o;
    acc.read += x.read * o;
    for (let k of ["av", "disk", "diskRead"])
      if (x[k] != null) {
        acc[k] += x[k] * o;
        has[k] += o;
      }
  }
  if (!w) return null;
  return {
    seconds: Math.round(t1 - t0),
    cpu: acc.cpu / w,
    peakCpu,
    read: acc.read / w,
    av: has.av ? acc.av / has.av : null,
    disk: has.disk ? acc.disk / has.disk : null,
    diskRead: has.diskRead ? acc.diskRead / has.diskRead : null,
  };
}
const round = (m) =>
  m && {
    ...m,
    cpu: r1(m.cpu),
    peakCpu: r1(m.peakCpu),
    read: Math.round(m.read),
    av: r1(m.av),
    disk: m.disk == null ? null : Math.round(m.disk * 100),
    diskRead: m.diskRead == null ? null : Math.round(m.diskRead),
  };
// Fixed-width buckets with a label each, and seconds per label up to `until`
// (time to the main menu) or the whole run.
function activity(intervals, { bucket = 10, until = null } = {}) {
  let end = intervals.at(-1)?.t1 || 0,
    stop = until ?? end,
    buckets = [],
    totals = Object.fromEntries(Object.keys(LABELS).map((k) => [k, 0]));
  for (let t = 0; t < end; t += bucket) {
    let m = mean(intervals, t, Math.min(end, t + bucket));
    if (!m) continue;
    let l = label(m);
    buckets.push({ t, ...round(m), label: l });
    if (t < stop) totals[l] += Math.min(bucket, stop - t);
  }
  for (let k in totals) totals[k] = Math.round(totals[k]);
  return { buckets, totals };
}

// Stored runs: <data>/measurements.json, newest first, at most 50.
const FILE = (data) => p.join(data, "measurements.json");
function runs(data) {
  try {
    let x = JSON.parse(fs.readFileSync(FILE(data), "utf8"));
    return Array.isArray(x) ? x : [];
  } catch {
    return [];
  }
}
function keep(data, run) {
  let list = [run, ...runs(data)].slice(0, 50);
  fs.mkdirSync(data, { recursive: true });
  fs.writeFileSync(FILE(data) + ".part", JSON.stringify(list));
  fs.renameSync(FILE(data) + ".part", FILE(data));
  return list;
}
function drop(data, id) {
  let list = runs(data).filter((x) => x.id !== id);
  fs.writeFileSync(FILE(data) + ".part", JSON.stringify(list));
  fs.renameSync(FILE(data) + ".part", FILE(data));
  return list;
}
// Wire a session to a line source (PowerShell's stdout). `spawn` is injectable.
function sample({
  spawn = require("child_process").spawn,
  platform = process.platform,
  exe = "ck3.exe",
  drives = [],
} = {}) {
  if (platform !== "win32") throw Error("Measuring a launch needs Windows.");
  return spawn(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      script({ exe: exeOf(null, exe), drives }),
    ],
    {
      windowsHide: true,
      stdio: ["ignore", "pipe", "ignore"],
    },
  );
}
module.exports = {
  SCRIPT,
  AV,
  EXES,
  DEFAULTS,
  LABELS,
  Session,
  script,
  exeOf,
  interval,
  label,
  mean,
  round,
  activity,
  runs,
  keep,
  drop,
  sample,
};
