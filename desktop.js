const {
    app,
    BrowserWindow,
    ipcMain,
    dialog,
    shell,
    session,
    net,
  } = require("electron"),
  fs = require("fs"),
  p = require("path"),
  { Worker } = require("worker_threads"),
  { read } = require("./core/discovery"),
  { EXPORT_TYPES, exportTarget, writeExport } = require("./core/exportfile");
let win, active, lastExport, measuring;
if (process.env.MODSCOPE_DATA)
  app.setPath("userData", process.env.MODSCOPE_DATA);
if (!app.requestSingleInstanceLock()) app.quit();
else
  app.whenReady().then(() => {
    const data = app.getPath("userData");
    session.defaultSession.setPermissionRequestHandler((w, p, cb) => cb(false));
    win = new BrowserWindow({
      width: 1320,
      height: 840,
      minWidth: 980,
      minHeight: 620,
      backgroundColor: "#101419",
      autoHideMenuBar: true,
      title: "ModScope",
      webPreferences: {
        preload: p.join(__dirname, "preload.js"),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (e) => e.preventDefault());
    win.loadFile("ui/index.html");
    require("./updater").start(
      { app, dialog, shell, net },
      () => win,
      () => (active && WRITES.test(activeOp) ? activeOp : ""),
    );
    app.on("second-instance", () => {
      if (!win || win.isDestroyed()) return;
      if (win.isMinimized()) win.restore();
      win.focus();
    });
    ipcMain.handle("call", async (e, op, arg) => {
      if (e.senderFrame !== win.webContents.mainFrame)
        throw Error("Frame rejected");
      switch (op) {
        case "pick":
          return (
            await dialog.showOpenDialog(win, {
              properties: [arg ? "openDirectory" : "openFile"],
            })
          ).filePaths[0];
        case "import": {
          let f = (
            await dialog.showOpenDialog(win, { properties: ["openFile"] })
          ).filePaths[0];
          if (f) return read(f, 16777216);
          return;
        }
        case "export": {
          // Validate before the dialog opens so a bad request never discards the user's work.
          if (!EXPORT_TYPES.includes(arg.ext) || typeof arg.text !== "string")
            throw Error("Unsupported export.");
          let { filePath: f } = await dialog.showSaveDialog(win, {
            defaultPath: "ModScope." + arg.ext,
            filters: [
              { name: arg.ext.toUpperCase() + " file", extensions: [arg.ext] },
            ],
          });
          if (!f) return false;
          let t = exportTarget(f, arg.ext);
          // The OS dialog confirmed overwriting the name it saw. If we added the extension,
          // it never saw the final name, so ask again before replacing a file.
          if (t.appended && fs.existsSync(t.file)) {
            let { response } = await dialog.showMessageBox(win, {
              type: "question",
              buttons: ["Replace", "Cancel"],
              defaultId: 1,
              cancelId: 1,
              message: p.basename(t.file) + " already exists. Replace it?",
            });
            if (response !== 0) return false;
          }
          return (lastExport = writeExport(f, arg.ext, arg.text));
        }
        case "reveal":
          if (lastExport) shell.showItemInFolder(lastExport);
          return;
        case "launch":
          if (/^\d+$/.test(arg))
            return shell.openExternal("steam://rungameid/" + arg);
          throw Error("Steam ID required");
        case "compare": {
          let [a, b] = arg.map((x) => read(x, 262144));
          if (a.includes("\0") || b.includes("\0"))
            throw Error("Binary content");
          return {
            a,
            b,
            diff:
              require("diff").createTwoFilesPatch(
                "Left",
                "Right",
                a,
                b,
                "",
                "",
                { timeout: 800 },
              ) || "Diff time limit",
          };
        }
        case "logs-list":
          // Read-only listing of log folders for Find recent and Monitor. Runs
          // here, outside the job queue, so a poll never collides with a job.
          return require("./core/diagnostics").logs(
            (Array.isArray(arg?.path) ? arg.path : []).map(String),
          );
        case "modlist":
          // Read-only and quick: runs here so it never blocks a worker job.
          return require("./core/modlist").list(
            { ...arg.g, docs: app.getPath("documents") },
            data,
            arg.s,
          );
        case "launch-direct": {
          // Fixed executable inside the game folder (core/modlist direct()), started
          // from its own folder so the game finds its files.
          let exe = require("./core/modlist").direct({
            id: String(arg?.id),
            dir: String(arg?.dir || ""),
            wotc: !!arg?.wotc,
            wotcManual: true,
          });
          if (!exe) throw Error("Game executable not found");
          require("child_process")
            .spawn(exe, [], {
              cwd: p.dirname(exe),
              detached: true,
              stdio: "ignore",
            })
            .unref();
          return true;
        }
        // Launch measurement (core/launch/measure). Runs here, beside jobs, for
        // as long as the game takes to reach its menu.
        case "measure-start":
          return measureStart(data, arg || {});
        case "measure-status": {
          const m = require("./core/launch/measure");
          return {
            live: measuring?.session.live() || null,
            last: measuring?.result || null,
            runs: m.runs(data),
            windows: process.platform === "win32",
          };
        }
        case "measure-stop":
          if (measuring && !measuring.result) {
            measuring.session.end("stopped");
            measuring.finish();
          }
          return measuring?.result || null;
        case "measure-delete":
          return require("./core/launch/measure").drop(data, String(arg));
        // Launch speed checks (core/launch/checks). Read-only probe of this PC.
        case "launch-checks":
          return launchChecks(data, arg || {});
        // Runs one fix (or its undo) from the last checks. The command is looked
        // up by id in cards built here; the window never sends command text.
        case "launch-fix":
          return launchFix(data, arg || {});
        case "cancel":
          stopChildren();
          return active?.terminate();
        default:
          if (active) throw Error("A job is running.");
          return new Promise((resolve, reject) => {
            // The shell knows the real Documents folder (OneDrive redirection included);
            // never trust a path the renderer supplied for it.
            let g = arg?.g && { ...arg.g, docs: app.getPath("documents") };
            activeOp = op;
            let w = (active = new Worker(p.join(__dirname, "worker.js"), {
              workerData: {
                ...arg,
                ...(g && { g }),
                op,
                db: p.join(data, "index.db"),
              },
            }));
            function end(err, value) {
              if (active !== w) return;
              active = activeOp = null;
              stopChildren();
              fs.appendFile(
                p.join(data, "activity.jsonl"),
                JSON.stringify({ time: new Date(), op, error: err?.message }) +
                  "\n",
                () => {},
              );
              if (err) reject(err);
              else resolve(value);
            }
            w.on("message", (x) => {
              if (x.child) {
                if (x.live) children.add(x.child);
                else children.delete(x.child);
              } else if (x.progress) {
                if (!win.isDestroyed())
                  win.webContents.send("progress", x.progress);
              } else end(x.error ? Error(x.error) : null, x.result);
            })
              .on("error", end)
              .on("exit", () =>
                end(Error("Job stopped. Last complete results retained.")),
              );
          });
      }
    });
  });
function measureStart(data, { label, mode, g, userDir, drives }) {
  const m = require("./core/launch/measure");
  if (measuring && !measuring.result) throw Error("A measurement is running.");
  let exe = m.exeOf(g?.id);
  let proc = m.sample({
      exe,
      drives: (Array.isArray(drives) ? drives : []).map(String).slice(0, 8),
    }),
    session = new m.Session({
      label: label || "Launch",
      startedBy: mode === "wait" ? "wait" : mode,
      game: String(g?.id || ""),
      exe,
      cores: require("os").cpus().length,
    });
  let run = (measuring = { session, proc, result: null });
  run.finish = () => {
    if (run.result) return;
    proc.kill();
    // The game's own log splits the run into loading phases (CK3 debug.log).
    let base = session.result();
    let ph = require("./core/launch/phases").forRun({
      gameId: String(g?.id || ""),
      userDir: String(userDir || ""),
      start: session.start,
      intervals: session.intervals,
      end: base.timeToIdle ?? base.duration,
    });
    run.result = ph ? { ...base, ...ph } : base;
    m.keep(data, run.result);
  };
  // A launch that never started keeps no run (the runs file stays as it was).
  run.discard = () => {
    proc.kill();
    run.result = { discarded: true };
    if (measuring === run) measuring = null;
  };
  // A missing PowerShell must not crash the main process.
  proc.on("error", () => {
    if (!run.result) run.discard();
  });
  require("readline")
    .createInterface({ input: proc.stdout })
    .on("line", (line) => {
      let x;
      try {
        x = JSON.parse(line);
      } catch {
        return;
      }
      if (session.feed(x)) run.finish();
    });
  proc.on("exit", () => {
    session.end("stopped");
    run.finish();
  });
  if (mode === "direct") {
    let exe = require("./core/modlist").direct({
      id: String(g?.id),
      dir: String(g?.dir || ""),
    });
    if (!exe) {
      run.discard();
      throw Error("Game executable not found");
    }
    let game = require("child_process").spawn(exe, [], {
      cwd: p.dirname(exe),
      detached: true,
      stdio: "ignore",
    });
    game.on("error", () => run.discard());
    game.unref();
  } else if (mode === "steam" && /^\d+$/.test(String(g?.id)))
    shell.openExternal("steam://rungameid/" + g.id);
  return session.live();
}
// ---- Launch speed checks ----
let lastChecks = [];
// Full path of the game's program, for the antivirus exclusion.
function gameExe(g) {
  let exe = require("./core/modlist").direct({
    id: String(g?.id),
    dir: String(g?.dir || ""),
  });
  if (exe) return exe;
  let name = require("./core/launch/measure").EXES[g?.id];
  let f = name && g?.dir ? p.join(String(g.dir), name) : "";
  return f && fs.existsSync(f) ? f : "";
}
function powershell(args, timeout = 60000) {
  return new Promise((resolve) =>
    require("child_process").execFile(
      "powershell.exe",
      args,
      { windowsHide: true, timeout, maxBuffer: 4 * 1024 * 1024 },
      (err, stdout) =>
        resolve({ code: err ? (err.code ?? 1) : 0, out: String(stdout) }),
    ),
  );
}
async function launchChecks(data, { g, userDir, mods }) {
  const c = require("./core/launch/checks"),
    m = require("./core/launch/measure");
  let ctx = c.context({
    g: { ...(g || {}), id: String(g?.id || ""), dir: String(g?.dir || "") },
    s: {
      userDir: String(userDir || ""),
      mods: (Array.isArray(mods) ? mods : []).map((x) => ({
        path: String(x || ""),
      })),
    },
    exe: gameExe(g),
    runs: m.runs(data),
  });
  let probe = {};
  if (process.platform === "win32") {
    let r = await powershell([
      "-NoProfile",
      "-NonInteractive",
      "-EncodedCommand",
      c.encode(c.probe(ctx.letters)),
    ]);
    try {
      probe = JSON.parse(r.out.trim() || "{}");
    } catch {}
  }
  lastChecks = c.cards(probe, ctx, { saves: c.saves(ctx.game, ctx.userDir) });
  return {
    windows: process.platform === "win32",
    time: Date.now(),
    cards: lastChecks,
    changes: c.changes(data),
  };
}
async function launchFix(data, { id, undo }) {
  const c = require("./core/launch/checks");
  if (process.platform !== "win32") throw Error("This needs Windows.");
  let f;
  if (undo) {
    // Undo what ModScope did: the newest recorded change for this fix, with the
    // revert command that was saved when it ran.
    let done = c.changes(data).find((x) => x.id === String(id) && x.ok);
    if (!done || done.undo || !done.revert)
      throw Error("ModScope has no change of this kind to undo.");
    f = { ...done, run: done.revert, command: done.revert, undo: done.command };
  } else {
    f = c.command(lastChecks, String(id));
    if (!f?.run) throw Error("Run the checks again first.");
  }
  let r = await powershell(c.launchArgs(f.run, f.admin), 300000);
  c.record(data, {
    time: Date.now(),
    id: f.id,
    label: f.label,
    admin: !!f.admin,
    undo: !!undo,
    command: f.run,
    revert: undo ? "" : f.undo,
    ok: r.code === 0,
  });
  if (r.code !== 0)
    throw Error(
      f.admin
        ? "Windows did not run it. The administrator prompt may have been declined."
        : "The command failed.",
    );
  return c.changes(data);
}
// Jobs that write to the user's files; an update waits for them to finish.
const WRITES =
  /^(backup|restore|patch-(build|remove)|textures-(build|remove|register|cleanup)|settings-(apply|restore)|modlist-(backup|apply|restore|delete))$/;
let activeOp = null;
// texconv processes started by the running job (core/textures/encode.js).
const children = new Set();
function stopChildren() {
  for (let pid of children)
    try {
      process.kill(pid);
    } catch {}
  children.clear();
}
app.on("window-all-closed", () => {
  measuring?.proc.kill();
  stopChildren();
  active?.terminate();
  app.quit();
});
