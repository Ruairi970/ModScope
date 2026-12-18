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
let win, active, lastExport;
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
    require("./updater").start({ app, dialog, shell, net }, () => win);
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
        case "cancel":
          return active?.terminate();
        default:
          if (active) throw Error("A job is running.");
          return new Promise((resolve, reject) => {
            // The shell knows the real Documents folder (OneDrive redirection included);
            // never trust a path the renderer supplied for it.
            let g = arg?.g && { ...arg.g, docs: app.getPath("documents") };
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
