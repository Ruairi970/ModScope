// Launch speed checks: read-only facts about this PC that change how long any
// modded game takes to load, turned into plain cards. Each card that suggests a
// change carries the exact command, the command that undoes it, and whether it
// needs administrator rights. ModScope runs a command only when the user presses
// its button (desktop.js "launch-fix"), and always builds it here from the
// check id, never from text the window sends.
//
// What the measurements and Microsoft's documentation support:
//  - Antivirus: real-time scanning of each file the game opens. On a 128-mod CK3
//    list Defender used 0.8-1.2 cores through the disk-heavy part of the load.
//    A process exclusion (Add-MpPreference -ExclusionProcess with the full path)
//    skips only files that this one program opens; downloads are still scanned
//    when Steam writes them. Microsoft: "Configure exclusions for files opened by
//    processes".
//  - Drive type: an HDD or Storage Spaces pool turns the disk phases into waits.
//  - Commit limit: a commit peak near the limit makes Windows grow the page file
//    during loading, or the game crashes out of memory.
//  - Power plan, Memory integrity, Game Mode, OneDrive and save folder size are
//    reported with their trade-offs. None of them removes game content.
const fs = require("fs"),
  p = require("path");

const GB = 1024 ** 3;
const POWER = {
  saver: "a1841308-3541-4fab-bc81-f71556f20b4a",
  balanced: "381b4222-f694-41f0-9685-ff5bb260df2e",
  high: "8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c",
};
const quote = (x) => "'" + String(x).replaceAll("'", "''") + "'";
const letter = (path) => {
  let m = String(path || "").match(/^([A-Za-z]):[\\/]/);
  return m ? m[1].toUpperCase() : "";
};

// PowerShell that prints one JSON object. `letters` are drive letters to describe.
function probe(letters = []) {
  let list = [...new Set(letters.filter((x) => /^[A-Z]$/.test(x)))];
  return [
    "$ErrorActionPreference='SilentlyContinue'",
    "$o = [ordered]@{}",
    "$s = Get-MpComputerStatus",
    "if ($s) { $o.defender = @{ on = [bool]$s.RealTimeProtectionEnabled; mode = [string]$s.AMRunningMode } }",
    "$pf = Get-MpPreference",
    "if ($pf) { $o.exclusions = @{ process = @($pf.ExclusionProcess | % { [string]$_ }); path = @($pf.ExclusionPath | % { [string]$_ }) } }",
    "$o.av = @(Get-CimInstance -Namespace root/SecurityCenter2 -ClassName AntiVirusProduct | % { [string]$_.displayName })",
    "$o.power = [string](powercfg /getactivescheme)",
    "$b = @(Get-CimInstance Win32_Battery)",
    "$o.battery = $b.Count; $o.onBattery = [bool]($b | ? { $_.BatteryStatus -eq 1 })",
    "$cs = Get-CimInstance Win32_ComputerSystem",
    "$o.ram = [double]$cs.TotalPhysicalMemory; $o.autoPage = [bool]$cs.AutomaticManagedPagefile",
    "$os = Get-CimInstance Win32_OperatingSystem",
    "$o.commitLimit = [double]$os.TotalVirtualMemorySize * 1024; $o.build = [string]$os.BuildNumber",
    "$o.pagefiles = @(Get-CimInstance Win32_PageFileUsage | % { @{ name = [string]$_.Name; mb = [double]$_.AllocatedBaseSize } })",
    "$dg = Get-CimInstance -Namespace root/Microsoft/Windows/DeviceGuard -ClassName Win32_DeviceGuard",
    "if ($dg) { $o.hvci = [bool](@($dg.SecurityServicesRunning) -contains 2) }",
    "$gb = Get-ItemProperty 'HKCU:\\Software\\Microsoft\\GameBar'",
    "if ($gb -and $null -ne $gb.AutoGameModeEnabled) { $o.gameMode = [int]$gb.AutoGameModeEnabled }",
    "$o.drives = @{}",
    "$letters = @(" +
      list.map(quote).join(",") +
      ") + @($o.pagefiles | % { $_.name.Substring(0, 1) }) | Select-Object -Unique",
    "foreach ($l in $letters) {",
    "  $v = Get-Volume -DriveLetter $l; $part = Get-Partition -DriveLetter $l; $disk = $part | Get-Disk",
    "  $pd = Get-PhysicalDisk | ? { [string]$_.DeviceId -eq [string]$disk.Number } | Select-Object -First 1",
    "  $o.drives[$l] = @{ free = [double]$v.SizeRemaining; size = [double]$v.Size; fs = [string]$v.FileSystem; media = [string]$pd.MediaType; bus = [string]$disk.BusType; model = [string]$disk.FriendlyName }",
    "}",
    "$o | ConvertTo-Json -Depth 5 -Compress",
  ].join("\n");
}

// The folders that matter for one game and the drive letters to probe.
function context({ g = {}, s = {}, exe = "", runs = [] }) {
  let mods = (s.mods || []).filter(
    (m) => m.path && (m.enabled == null || m.enabled === true),
  );
  let modDirs = new Map();
  for (let m of mods) {
    let l = letter(m.path);
    if (!l) continue;
    if (!modDirs.has(l)) modDirs.set(l, 0);
    modDirs.set(l, modDirs.get(l) + 1);
  }
  let userDir = s.userDir || g.user || "";
  let letters = [
    letter(g.dir),
    letter(userDir),
    ...modDirs.keys(),
    // The page file's drive is added after the probe reads it.
  ].filter(Boolean);
  return {
    game: String(g.id || s.gameId || ""),
    name: g.name || "",
    dir: g.dir || "",
    exe,
    userDir,
    modDrives: Object.fromEntries(modDirs),
    letters: [...new Set(letters)],
    run: runs.find((r) => !r.game || r.game === String(g.id)) || null,
  };
}

const SAVES = {
  1158310: "save games",
  268500: "XComGame/SaveData",
  294100: "Saves",
};
// Count and size of the save folder (top level only, so it stays fast).
function saves(gameId, userDir) {
  let sub = SAVES[gameId];
  if (!sub || !userDir) return null;
  let dir = p.join(userDir, ...sub.split("/")),
    files = 0,
    bytes = 0;
  try {
    for (let e of fs.readdirSync(dir, { withFileTypes: true }))
      if (e.isFile())
        try {
          bytes += fs.statSync(p.join(dir, e.name)).size;
          files++;
        } catch {}
  } catch {
    return null;
  }
  return { dir, files, bytes };
}

const hidden = (list) =>
  (list || []).some((x) => /^N\/A|administrator/i.test(String(x)));
const share = (run, k) =>
  run?.timeToIdle || run?.menuAt
    ? (run.totals?.[k] || 0) / (run.menuAt || run.timeToIdle)
    : null;
const pct = (x) => Math.round(x * 100) + "%";
const size = (n) =>
  n >= GB ? (n / GB).toFixed(1) + " GB" : Math.round(n / 1024 ** 2) + " MB";

// Turns probe output + context into cards. Pure: every input is passed in.
function cards(probe = {}, ctx = {}, extra = {}) {
  let out = [],
    run = ctx.run,
    exePath = ctx.exe || "";
  const add = (c) => out.push({ fixes: [], evidence: [], ...c });

  // ---- Antivirus ----
  let avShare = share(run, "antivirus");
  let avSeconds = run?.totals?.antivirus || 0;
  let measuredAv =
    avShare != null
      ? `Last measured launch (${run.label}): antivirus was the main limit for ${avSeconds} s (${pct(avShare)} of the time to the menu).`
      : "";
  let def = probe.defender;
  let others = (probe.av || []).filter((n) => !/defender/i.test(n));
  if (def?.on) {
    let ex = probe.exclusions?.process || [];
    let known = !hidden(ex);
    let has =
      known &&
      ex.some(
        (x) =>
          x.toLowerCase() === exePath.toLowerCase() ||
          x.toLowerCase() === p.win32.basename(exePath).toLowerCase(),
      );
    if (has)
      add({
        id: "defender",
        area: "antivirus",
        tone: "ok",
        title: "Defender skips the files the game opens",
        why: "A process exclusion for the game is in place, so real-time scanning does not slow file reads during loading.",
        evidence: [exePath, measuredAv].filter(Boolean),
      });
    else
      add({
        id: "defender",
        area: "antivirus",
        tone: exePath
          ? avShare != null && avShare >= 0.05
            ? "warning"
            : "suggestion"
          : "info",
        title: "Let Defender skip files the game opens",
        why:
          "Microsoft Defender scans every file the game opens while it loads. With hundreds of mods that is tens of thousands of files, and the scanning runs alongside the game's own work. A process exclusion tells Defender to skip files that this one program opens. The mods are still scanned when Steam or a mod manager downloads or writes them." +
          (known
            ? ""
            : " Windows hides the current exclusions from non-administrators, so ModScope cannot tell whether one is already set."),
        evidence: [
          exePath ? "Game program: " + exePath : "Game program not found.",
          "Real-time protection: on" + (def.mode ? " (" + def.mode + ")" : ""),
          measuredAv,
        ].filter(Boolean),
        risk: "Files the game opens are no longer scanned when it opens them. Mods are data and script, and they are scanned when they are written. Only the one program at this exact path is excluded.",
        fixes: exePath
          ? [
              {
                id: "defender-add",
                label: "Add exclusion",
                admin: true,
                command: "Add-MpPreference -ExclusionProcess " + quote(exePath),
                undo: "Remove-MpPreference -ExclusionProcess " + quote(exePath),
              },
            ]
          : [],
      });
  }
  if (others.length)
    add({
      id: "antivirus-other",
      area: "antivirus",
      tone: avShare != null && avShare >= 0.05 ? "suggestion" : "info",
      title: "Antivirus: " + others.join(", "),
      why: "Another antivirus is installed. Add the game's program as a process (or application) exclusion in its settings so files the game opens are not scanned on every launch. ModScope cannot change another antivirus's settings.",
      evidence: [exePath && "Game program: " + exePath, measuredAv].filter(
        Boolean,
      ),
    });

  // ---- Drives ----
  let d = probe.drives || {};
  const kind = (l) => {
    let x = d[l];
    if (!x) return "";
    if (/spaces/i.test(x.bus)) return "Storage Spaces";
    if (/hdd/i.test(x.media)) return "HDD";
    if (/ssd/i.test(x.media)) return /nvme/i.test(x.bus) ? "NVMe SSD" : "SSD";
    return x.bus || "";
  };
  let places = [
    ["Game", letter(ctx.dir)],
    ...Object.entries(ctx.modDrives || {}).map(([l, n]) => [n + " mods", l]),
    ["Game data folder", letter(ctx.userDir)],
  ].filter(([, l]) => l);
  let slow = places.filter(([, l]) => /HDD|Spaces/.test(kind(l)));
  let diskShare = share(run, "disk");
  if (places.length)
    add({
      id: "drives",
      area: "disk",
      tone: slow.length
        ? diskShare != null && diskShare >= 0.1
          ? "warning"
          : "suggestion"
        : "ok",
      title: slow.length
        ? "Game files are on a slow drive"
        : "Game and mods are on SSDs",
      why: slow.length
        ? "Loading reads every mod file. On a hard drive or a Storage Spaces pool those reads become waits. Move the Steam library (game and Workshop mods move together) to an SSD with Steam → Settings → Storage → Move. For the game data folder, use the game's own folder setting or ModScope's data folder override."
        : "Nothing to do. The drives the game reads from are solid state.",
      evidence: places.map(
        ([what, l]) =>
          what +
          ": " +
          l +
          ": " +
          (kind(l) || "type unknown") +
          (d[l]?.model ? " (" + d[l].model + ")" : "") +
          (d[l]?.free ? ", " + size(d[l].free) + " free" : ""),
      ),
    });

  // ---- Memory: commit limit and page file ----
  let limit = probe.commitLimit,
    peak = run?.commitPeak;
  let pf = (probe.pagefiles || []).map(
    (x) => x.name + " " + Math.round(x.mb / 1024) + " GB now",
  );
  if (limit && peak) {
    let tight = peak > 0.9 * limit;
    let grew = probe.autoPage || pf.length;
    add({
      id: "commit",
      area: "memory",
      tone: tight ? "warning" : "ok",
      title: tight
        ? "The game nearly runs out of memory while loading"
        : "Enough memory for this launch",
      why: tight
        ? "The last launch reserved almost all memory Windows can hand out (RAM plus page file). Windows then grows the page file in the middle of loading, which costs time, or the game crashes. Set a fixed page file large enough on an SSD: System → About → Advanced system settings → Performance → Advanced → Virtual memory." +
          (grew ? "" : " No page file is set at all.")
        : "The last launch's commit peak stayed below the limit.",
      evidence: [
        "Commit peak (last launch): " + size(peak),
        "Commit limit now: " + size(limit),
        "RAM: " + (probe.ram ? size(probe.ram) : "unknown"),
        ...pf,
        probe.autoPage ? "Page file managed by Windows" : "",
      ].filter(Boolean),
    });
  } else if (limit)
    add({
      id: "commit",
      area: "memory",
      tone: "info",
      title: "Memory: measure a launch to compare",
      why: "Measure one launch and ModScope compares the game's commit peak with what Windows can hand out.",
      evidence: [
        "Commit limit now: " + size(limit),
        "RAM: " + (probe.ram ? size(probe.ram) : "unknown"),
        ...pf,
      ],
    });
  for (let x of probe.pagefiles || []) {
    let l = letter(x.name);
    if (l && /HDD|Spaces/.test(kind(l)))
      add({
        id: "pagefile-drive",
        area: "memory",
        tone: "suggestion",
        title: "The page file is on a slow drive",
        why: "Large mod lists push part of the game's memory into the page file. On a hard drive that is slow. Move it to an SSD in the Virtual memory settings.",
        evidence: [x.name + ": " + kind(l)],
      });
  }

  // ---- CPU: power plan, battery, Memory integrity, Game Mode ----
  let engineShare = share(run, "engine");
  let scheme = String(probe.power || "").toLowerCase();
  let active = Object.entries(POWER).find(([, guid]) => scheme.includes(guid));
  let current = scheme.match(/[0-9a-f]{8}-[0-9a-f-]{27}/)?.[0] || "";
  if (probe.onBattery)
    add({
      id: "battery",
      area: "engine",
      tone: "warning",
      title: "Running on battery",
      why: "On battery Windows limits the processor. Plug in before launching.",
    });
  if (active?.[0] === "saver")
    add({
      id: "power",
      area: "engine",
      tone: "suggestion",
      title: "Power saver plan slows loading",
      why: "Much of loading is the game's own processor work. Power saver holds the processor's clock down. Balanced is fine on most PCs; this switches to it.",
      evidence: [String(probe.power).trim()],
      fixes: [
        {
          id: "power-balanced",
          label: "Switch to Balanced",
          admin: false,
          command: "powercfg /setactive " + POWER.balanced,
          undo: current ? "powercfg /setactive " + current : "",
        },
      ],
    });
  else if (probe.power)
    add({
      id: "power",
      area: "engine",
      tone: "ok",
      title: "Power plan: " + (active ? active[0] : "custom"),
      why: "The power plan does not hold the processor back. High performance rarely changes load time on desktops.",
      evidence: [String(probe.power).trim()],
    });
  if (probe.hvci)
    add({
      id: "hvci",
      area: "engine",
      tone: "info",
      title: "Memory integrity is on",
      why: "Memory integrity (Core isolation) protects Windows from malicious drivers. Microsoft says it can cost some performance in games. ModScope does not suggest turning it off: the security benefit is real and the effect on load time is small and unmeasured here. It is listed so you know it exists.",
    });
  if (probe.gameMode === 0)
    add({
      id: "gamemode",
      area: "engine",
      tone: "info",
      title: "Game Mode is off",
      why: "Game Mode asks Windows to hold back background work such as updates while a game runs. Turn it on in Settings → Gaming → Game Mode. Its effect on load time is small.",
    });

  // ---- Engine-bound share: what is left ----
  if (engineShare != null && engineShare >= 0.3)
    add({
      id: "engine",
      area: "engine",
      tone: "info",
      title:
        "The game's own processing is " + pct(engineShare) + " of the load",
      why: "In this part the game reads script and builds its database on a few processor threads while the disk sits mostly idle. No Windows setting shortens it. It shrinks only with less script to read or a faster processor. Patch Builder can hide script files whose every definition an identical copy elsewhere already provides, which changes nothing in game.",
      evidence: run?.phases
        ? run.phases
            .filter((x) => x.label === "engine")
            .map(
              (x) =>
                x.name +
                ": " +
                x.seconds +
                " s at " +
                x.cpu +
                " cores (peak " +
                x.peakCpu +
                ")",
            )
        : [],
    });

  // ---- Files Windows might sync or scan ----
  if (/onedrive/i.test(ctx.userDir || ""))
    add({
      id: "onedrive",
      area: "disk",
      tone: "suggestion",
      title: "The game data folder is inside OneDrive",
      why: "The game writes logs and saves here and reads its mod list from it while loading. OneDrive syncs every change and can leave files online-only, so the game waits while they download. Right-click the folder → Always keep on this device, or move the game's data folder out of OneDrive.",
      evidence: [ctx.userDir],
    });
  let sv = extra.saves;
  if (sv && (sv.bytes > 2 * GB || sv.files > 300))
    add({
      id: "saves",
      area: "disk",
      tone: "info",
      title: "Large save folder: " + sv.files + " saves, " + size(sv.bytes),
      why: "Some games read the save folder while starting. Players report faster starts after moving old saves away, but ModScope has not measured it. Move old saves into another folder to test; nothing is lost and moving them back restores them.",
      evidence: [sv.dir],
    });
  return out;
}

// The command for one fix id, rebuilt from fresh cards. `undo` picks the undo.
function command(list, id, undo = false) {
  for (let c of list)
    for (let f of c.fixes || [])
      if (f.id === id) return { ...f, run: undo ? f.undo : f.command };
  return null;
}
// PowerShell -EncodedCommand text (UTF-16LE base64), so no quoting reaches a shell.
const encode = (text) =>
  Buffer.from(String(text), "utf16le").toString("base64");
// Arguments for powershell.exe that run `cmd`, elevated through Windows' own
// administrator prompt when `admin` is set.
function launchArgs(cmd, admin) {
  let inner = encode(cmd + "; exit $LASTEXITCODE");
  if (!admin)
    return ["-NoProfile", "-NonInteractive", "-EncodedCommand", inner];
  let outer =
    "$p = Start-Process powershell.exe -Verb RunAs -Wait -PassThru -WindowStyle Hidden -ArgumentList '-NoProfile','-NonInteractive','-EncodedCommand','" +
    inner +
    "'; exit $p.ExitCode";
  return ["-NoProfile", "-NonInteractive", "-EncodedCommand", encode(outer)];
}

// Changes ModScope made through a fix button, so each can be undone later.
const FILE = (data) => p.join(data, "launch-changes.json");
function changes(data) {
  try {
    let x = JSON.parse(fs.readFileSync(FILE(data), "utf8"));
    return Array.isArray(x) ? x : [];
  } catch {
    return [];
  }
}
function record(data, entry) {
  let list = [entry, ...changes(data)].slice(0, 100);
  fs.mkdirSync(data, { recursive: true });
  fs.writeFileSync(FILE(data) + ".part", JSON.stringify(list, null, 1));
  fs.renameSync(FILE(data) + ".part", FILE(data));
  return list;
}

module.exports = {
  POWER,
  probe,
  context,
  saves,
  cards,
  command,
  launchArgs,
  encode,
  changes,
  record,
  letter,
};
