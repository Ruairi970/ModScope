const {
    app,
    BrowserWindow,
    ipcMain,
    dialog,
    shell,
    session,
  } = require("electron"),
  fs = require("fs"),
  p = require("path"),
  { Worker } = require("worker_threads"),
  { read } = require("./core/discovery");
let win, active;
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
    app.on("second-instance", () => {
      win.restore();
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
          let { filePath: f } = await dialog.showSaveDialog(win, {
            defaultPath: "ModScope." + arg.ext,
          });
          if (!f) return false;
          if (
            !["html", "json", "md", "txt"].includes(arg.ext) ||
            p.extname(f).slice(1) !== arg.ext
          )
            throw Error("Keep the report extension.");
          fs.writeFileSync(f, arg.text, { flag: "wx" });
          return true;
        }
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
        case "cancel":
          return active?.terminate();
        default:
          if (active) throw Error("A job is running.");
          return new Promise((resolve, reject) => {
            let w = (active = new Worker(p.join(__dirname, "worker.js"), {
              workerData: { ...arg, op, db: p.join(data, "index.db") },
            }));
            function end(err, value) {
              if (active !== w) return;
              active = null;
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
              if (x.progress) {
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
app.on("window-all-closed", () => {
  active?.terminate();
  app.quit();
});
