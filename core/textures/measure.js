// Phase 4: measure a Crusader Kings III launch on Windows. A PowerShell loop
// samples ck3.exe every 2 s (commit, working set, bytes read, CPU time); the run
// ends when CPU stays idle for 60 s (the main menu), when the game exits, or on
// the user's stop. Read-only: it never touches game or mod files.
const fs = require("fs"),
  p = require("path");

const SCRIPT = [
  "$ErrorActionPreference='SilentlyContinue'",
  "while ($true) {",
  "  $t = [DateTimeOffset]::Now.ToUnixTimeMilliseconds()",
  "  $x = Get-CimInstance Win32_Process -Filter \"Name='ck3.exe'\" | Select-Object -First 1",
  "  if ($x) { '{\"t\":' + $t + ',\"pid\":' + $x.ProcessId + ',\"commit\":' + $x.PrivatePageCount + ',\"ws\":' + $x.WorkingSetSize + ',\"read\":' + $x.ReadTransferCount + ',\"cpu\":' + ($x.KernelModeTime + $x.UserModeTime) + '}' }",
  "  else { '{\"t\":' + $t + ',\"none\":true}' }",
  "  Start-Sleep -Seconds 2",
  "}",
].join("\n");

const DEFAULTS = {
  idleSeconds: 60,
  // Below this share of one core the game counts as idle (main menu).
  idleCpu: 0.35,
  // Give up after this long with no process, and after this long in total.
  waitSeconds: 600,
  maxSeconds: 2700,
};
// Turns samples into a run. feed() returns true when the run should end.
class Session {
  constructor({
    label = "Launch",
    startedBy = "wait",
    start = Date.now(),
    ...o
  } = {}) {
    this.o = { ...DEFAULTS, ...o };
    this.label = String(label).slice(0, 80);
    this.startedBy = startedBy;
    this.start = start;
    this.seen = null;
    this.prev = null;
    this.idleFrom = null;
    this.peak = { commit: 0, ws: 0 };
    this.read = 0;
    this.cpu = 0;
    this.series = [];
    this.ended = null;
    this.pid = null;
  }
  feed(x) {
    if (this.ended) return true;
    let elapsed = (x.t - this.start) / 1000;
    if (x.none || x.commit == null) {
      if (this.seen) return this.end("exited", x.t);
      if (elapsed > this.o.waitSeconds) return this.end("no game", x.t);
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
    return {
      label: this.label,
      running: !this.ended,
      found: !!this.seen,
      elapsed: Math.round(((this.prev?.t || Date.now()) - this.start) / 1000),
      commitPeak: this.peak.commit,
      read: this.read,
      idle: this.idleFrom
        ? Math.round(((this.prev?.t || 0) - this.idleFrom) / 1000)
        : 0,
    };
  }
  result() {
    let why = this.ended?.why || "stopped";
    // Downsample to at most 300 points for the stored chart.
    let step = Math.max(1, Math.ceil(this.series.length / 300));
    return {
      id: String(this.start) + "-" + Math.random().toString(36).slice(2, 6),
      label: this.label,
      time: this.start,
      startedBy: this.startedBy,
      ended: why,
      timeToIdle:
        why === "idle" && this.idleFrom
          ? Math.round((this.idleFrom - this.start) / 1000)
          : null,
      duration: Math.round(((this.ended?.t || Date.now()) - this.start) / 1000),
      commitPeak: this.peak.commit,
      wsPeak: this.peak.ws,
      read: this.read,
      cpuSeconds: Math.round(this.cpu),
      samples: this.series.length,
      series: this.series.filter((_, i) => i % step === 0),
      settings: { idleSeconds: this.o.idleSeconds, idleCpu: this.o.idleCpu },
    };
  }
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
} = {}) {
  if (platform !== "win32") throw Error("Measuring a launch needs Windows.");
  return spawn(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-Command", SCRIPT],
    {
      windowsHide: true,
      stdio: ["ignore", "pipe", "ignore"],
    },
  );
}
module.exports = { SCRIPT, DEFAULTS, Session, runs, keep, drop, sample };
