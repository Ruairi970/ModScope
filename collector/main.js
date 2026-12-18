const { app, BrowserWindow, dialog, ipcMain, session } = require("electron"),
  p = require("path"),
  fs = require("fs"),
  { Worker } = require("worker_threads");
let win,
  worker,
  roots = [],
  games = [],
  paths = {},
  preview;
function run(data) {
  return new Promise((ok, no) => {
    let w = (worker = new Worker(p.join(__dirname, "worker.js"), {
      workerData: data,
    }));
    function done(err, value) {
      if (worker !== w) return;
      worker = null;
      err ? no(err) : ok(value);
    }
    w.on("error", done)
      .on("exit", () => done(Error("Cancelled or stopped.")))
      .on("message", (m) => {
        if (m.progress) win.webContents.send("progress", m.progress);
        else done(m.error ? Error(m.error) : null, m.result);
      });
  });
}
app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((w, p, cb) => cb(false));
  win = new BrowserWindow({
    width: 1040,
    height: 810,
    minWidth: 720,
    minHeight: 550,
    backgroundColor: "#101419",
    autoHideMenuBar: true,
    webPreferences: {
      preload: p.join(__dirname, "bridge.js"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.on("closed", () => {
    worker?.terminate();
    app.quit();
  });
  ipcMain.handle("tool", async (e, op, arg) => {
    if (e.sender !== win.webContents) throw Error("Invalid request");
    if (op === "cancel") return worker?.terminate();
    if (worker) throw Error("Scan running");
    if (op === "export") {
      if (!preview) throw Error("Collect first");
      const { filePath: f } = await dialog.showSaveDialog(win, {
        defaultPath: "ModScope-diagnostics.zip",
        filters: [{ name: "ZIP", extensions: ["zip"] }],
      });
      if (!f) return;
      if (!/\.zip$/i.test(f)) throw Error("Keep the ZIP extension.");
      fs.writeFileSync(f, require("./collect").zip(preview), { flag: "wx" });
      return f;
    }
    preview = null;
    if (
      ["library", "user", "extra", "log", "report", "ironyFile"].includes(op)
    ) {
      let f = (
        await dialog.showOpenDialog(win, {
          properties: [
            ["log", "report", "ironyFile"].includes(op)
              ? "openFile"
              : "openDirectory",
          ],
        })
      ).filePaths[0];
      if (!f) return;
      if (op === "library") roots.push(f);
      else {
        paths[op] = f;
        return f;
      }
    }
    if (op === "reset") {
      paths = {};
      return;
    }
    if (op === "discover" || op === "library") {
      const r = await run({ discover: roots });
      games = r.games;
      paths = {};
      return {
        games: games.map((x) => x.name + " • " + x.id + " • " + x.dir),
        errors: r.errors,
      };
    }
    if (op === "collect") {
      const game = games[arg.index];
      if (!game) throw Error("Select an installation");
      preview = await run({
        game: {
          ...game,
          docs: app.getPath("documents"),
          user: paths.user,
          extra: paths.extra ? [paths.extra] : [],
          wotc: arg.wotc,
          version: arg.version || undefined,
        },
        options: arg,
        ironyFile: paths.ironyFile,
        roaming: app.getPath("appData"),
        log: paths.log,
        report: paths.report,
        activity: p.join(app.getPath("appData"), "modscope", "activity.jsonl"),
      });
      return preview;
    }
  });
  win.loadFile(p.join(__dirname, "index.html"));
});
