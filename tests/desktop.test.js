// Loads the real desktop.js against a mocked "electron" module and drives its IPC handler.
// Verifies wiring only. It is not a substitute for running the packaged app on Windows.
const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("fs"),
  os = require("os"),
  Module = require("module"),
  { join: j } = require("path");
const fixture = require("./fixture");

async function boot({ documents, save, ask }) {
  let handler,
    calls = { reveal: [], ask: 0 };
  const win = {
    webContents: {
      mainFrame: {},
      setWindowOpenHandler() {},
      on() {},
      send() {},
    },
    loadFile() {},
    restore() {},
    focus() {},
    isDestroyed: () => false,
  };
  const fake = {
    app: {
      setPath() {},
      requestSingleInstanceLock: () => true,
      whenReady: () => Promise.resolve(),
      getPath: (n) => (n === "documents" ? documents : os.tmpdir()),
      on() {},
      quit() {},
    },
    BrowserWindow: function () {
      return win;
    },
    ipcMain: { handle: (n, f) => (handler = f) },
    dialog: {
      showSaveDialog: async () => ({ filePath: save() }),
      showMessageBox: async () => {
        calls.ask++;
        return { response: ask };
      },
      showOpenDialog: async () => ({ filePaths: [] }),
    },
    shell: { showItemInFolder: (f) => calls.reveal.push(f) },
    session: { defaultSession: { setPermissionRequestHandler() {} } },
  };
  const load = Module._load;
  Module._load = function (req, ...rest) {
    return req === "electron" ? fake : load.call(this, req, ...rest);
  };
  delete require.cache[require.resolve("../desktop.js")];
  try {
    require("../desktop.js");
    await new Promise((r) => setImmediate(r));
  } finally {
    Module._load = load;
  }
  assert.ok(handler, "IPC handler registered");
  return {
    calls,
    call: (op, arg) =>
      handler({ senderFrame: win.webContents.mainFrame }, op, arg),
  };
}

test("A3: export replaces an existing file after the OS dialog confirmed overwrite", async () => {
  let dir = fs.mkdtempSync(j(os.tmpdir(), "ms-dt-")),
    f = j(dir, "ModScope.json");
  fs.writeFileSync(f, "old");
  let app = await boot({ documents: dir, save: () => f, ask: 0 });
  assert.equal(await app.call("export", { ext: "json", text: "new" }), f);
  assert.equal(fs.readFileSync(f, "utf8"), "new");
  assert.equal(
    app.calls.ask,
    0,
    "no second prompt when the OS saw the final name",
  );
  await app.call("reveal");
  assert.deepEqual(app.calls.reveal, [f]);
});

test("A3: added extension that would replace a file asks first and honours Cancel", async () => {
  let dir = fs.mkdtempSync(j(os.tmpdir(), "ms-dt-")),
    existing = j(dir, "report.html");
  fs.writeFileSync(existing, "keep");
  let app = await boot({
    documents: dir,
    save: () => j(dir, "report"),
    ask: 1,
  });
  assert.equal(await app.call("export", { ext: "html", text: "<p>" }), false);
  assert.equal(app.calls.ask, 1);
  assert.equal(fs.readFileSync(existing, "utf8"), "keep");
  app = await boot({ documents: dir, save: () => j(dir, "report"), ask: 0 });
  assert.equal(
    await app.call("export", { ext: "html", text: "<p>" }),
    existing,
  );
  assert.equal(fs.readFileSync(existing, "utf8"), "<p>");
});

test("A3: bad export type is refused before any dialog or write", async () => {
  let dir = fs.mkdtempSync(j(os.tmpdir(), "ms-dt-")),
    app = await boot({ documents: dir, save: () => j(dir, "x.exe"), ask: 0 });
  await assert.rejects(
    app.call("export", { ext: "exe", text: "x" }),
    /Unsupported/,
  );
  assert.deepEqual(fs.readdirSync(dir), []);
});

test("A1: desktop passes the shell's Documents folder to the worker and ignores a renderer-supplied one", async () => {
  let f = fixture(),
    docs = j(f.root, "OneDrive/Documents"),
    data = j(docs, "Paradox Interactive/Crusader Kings III");
  fs.cpSync(f.user, data, { recursive: true });
  let g = { ...f.g, docs: j(f.root, "attacker") };
  delete g.user;
  let app = await boot({ documents: docs, save: () => null, ask: 0 }),
    r = await app.call("scan", { g });
  // The result crosses IPC as one string; the owner/index lookups stay in index.db.
  assert.equal(typeof r.__json, "string");
  let s = JSON.parse(r.__json);
  assert.equal(s.owners, undefined);
  assert.equal(s.index, undefined);
  assert.equal(s.userDir.path, data);
  assert.match(s.userDir.source, /Windows Documents folder/);
  assert.ok(s.mods.some((m) => m.enabled === true));
});

test("B2: environment report op runs in the worker, uses the shell's Documents folder and redacts it", async () => {
  let { launcherDb } = require("./launcher-fixture"),
    f = fixture(),
    docs = j(f.root, "OneDrive/Documents"),
    data = j(docs, "Paradox Interactive/Crusader Kings III");
  fs.cpSync(f.user, data, { recursive: true });
  launcherDb(j(data, "launcher-v2.sqlite")).close();
  let g = { ...f.g };
  delete g.user;
  let app = await boot({ documents: docs, save: () => null, ask: 0 }),
    r = await app.call("envreport", { g });
  assert.equal(r.dataFolder.found, true);
  assert.equal(r.dataFolder.source, "Windows Documents folder");
  assert.equal(r.launcher.readable, true);
  assert.ok(
    !JSON.stringify(r).includes(data),
    "raw folder path must be redacted",
  );
});
