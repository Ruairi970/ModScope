const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("fs"),
  os = require("os"),
  { join: j } = require("path");
const fixture = require("./fixture"),
  { scan } = require("../core/scan"),
  { resolveUserDir } = require("../core/userdir"),
  { writeExport } = require("../core/exportfile");

function descriptor(f, dir, name, line) {
  f.put(j(dir, "descriptor.mod"), 'name="' + name + '"\nversion="1"\n');
  f.put(j(dir, "common/" + name + ".txt"), "x = 1");
  f.put(j(f.user, "mod", line.file), line.text);
}

// ---------------------------------------------------------------- A2
test("A2: local mods bind to dlc_load.json whether inside or outside mod/", async () => {
  let f = fixture(),
    inside = j(f.user, "mod/local_in"),
    outside = j(f.root, "loc/b");
  descriptor(f, inside, "Inside", {
    file: "alpha.mod",
    text: 'name="Inside"\npath="' + inside + '"\n',
  });
  descriptor(f, outside, "Outside", {
    file: "bravo.mod",
    text: 'name="Outside"\npath="' + outside + '"\n',
  });
  f.put(
    j(f.user, "dlc_load.json"),
    JSON.stringify({
      enabled_mods: ["mod/alpha.mod", "mod/bravo.mod"],
    }),
  );
  let s = await scan(f.g, f.db),
    a = s.mods.find((m) => m.name === "Inside"),
    b = s.mods.find((m) => m.name === "Outside");
  assert.ok(a, "inside mod indexed");
  assert.ok(b, "outside mod indexed automatically");
  assert.equal(a.enabled, true);
  assert.equal(b.enabled, true, "outside mod bound by descriptor filename");
  assert.equal(b.pos, 2);
  assert.ok(!s.errors.some((e) => /External mod path not indexed/.test(e)));
  assert.ok(!s.errors.some((e) => /no indexed provider/.test(e)));
});

test("A2: missing target warns, genuine target does not", async () => {
  let f = fixture(),
    gone = j(f.root, "loc/gone");
  f.put(j(f.user, "mod/ghost.mod"), 'name="Ghost"\npath="' + gone + '"\n');
  f.put(
    j(f.user, "dlc_load.json"),
    JSON.stringify({ enabled_mods: ["mod/ghost.mod"] }),
  );
  let s = await scan(f.g, f.db);
  assert.ok(
    s.errors.some((e) => /External mod path missing: .*ghost\.mod/.test(e)),
  );
  assert.equal(s.mods.find((m) => m.name === "gone")?.missing, true);
});

test("A2: root paths and .. traversal in descriptors are rejected, not indexed", async () => {
  let f = fixture(),
    root = require("path").parse(f.root).root;
  f.put(j(f.user, "mod/rooty.mod"), 'name="R"\npath="' + root + '"\n');
  f.put(j(f.user, "mod/dotty.mod"), 'name="D"\npath="../../etc"\n');
  f.put(
    j(f.user, "dlc_load.json"),
    JSON.stringify({ enabled_mods: ["mod/rooty.mod", "mod/dotty.mod"] }),
  );
  let s = await scan(f.g, f.db);
  assert.ok(
    s.errors.some((e) => /drive or filesystem root: .*rooty\.mod/.test(e)),
  );
  assert.ok(!s.mods.some((m) => m.path === root));
  assert.ok(!s.mods.some((m) => /etc$/.test(m.path)));
});

// ---------------------------------------------------------------- A1
test("A1: redirected Documents (OneDrive) is found via the Electron-supplied path", () => {
  let root = fs.mkdtempSync(j(os.tmpdir(), "ms-docs-")),
    home = j(root, "home"),
    redirected = j(root, "OneDrive/Documents"),
    data = j(redirected, "Paradox Interactive/Crusader Kings III");
  fs.mkdirSync(j(home, "Documents"), { recursive: true }); // empty default
  fs.mkdirSync(data, { recursive: true });
  let r = resolveUserDir(
    { docs: redirected },
    "Paradox Interactive/Crusader Kings III",
    {
      home,
      env: {},
    },
  );
  assert.equal(r.dir, data);
  assert.equal(r.found, true);
  assert.match(r.source, /Windows Documents folder/);
  assert.ok(r.candidates.length >= 2);
});

test("A1: without a docs hint, OneDrive environment folders are probed before the default", () => {
  let root = fs.mkdtempSync(j(os.tmpdir(), "ms-docs-")),
    home = j(root, "home"),
    od = j(root, "OD"),
    data = j(od, "Documents/Paradox Interactive/Crusader Kings III");
  fs.mkdirSync(j(home, "Documents/Paradox Interactive/Crusader Kings III"), {
    recursive: true,
  });
  fs.mkdirSync(data, { recursive: true });
  let r = resolveUserDir({}, "Paradox Interactive/Crusader Kings III", {
    home,
    env: { OneDrive: od },
  });
  assert.equal(r.dir, data);
  assert.match(r.source, /OneDrive/);
});

test("A1: explicit user folder wins; nothing found falls back to the docs path", () => {
  let root = fs.mkdtempSync(j(os.tmpdir(), "ms-docs-")),
    home = j(root, "home"),
    chosen = j(root, "chosen");
  fs.mkdirSync(chosen);
  let r = resolveUserDir(
    { user: chosen, docs: j(root, "D") },
    "Paradox Interactive/Crusader Kings III",
    { home, env: {} },
  );
  assert.equal(r.dir, chosen);
  assert.match(r.source, /Chosen/);
  r = resolveUserDir(
    { docs: j(root, "D") },
    "Paradox Interactive/Crusader Kings III",
    { home, env: {} },
  );
  assert.equal(r.found, false);
  assert.equal(r.dir, j(root, "D/Paradox Interactive/Crusader Kings III"));
  assert.equal(resolveUserDir({}, "", { home, env: {} }).dir, "");
});

test("A1: scan finds mods, load list and logs through g.docs, and reports the folder", async () => {
  let f = fixture(),
    docs = j(f.root, "Redirected/Documents"),
    data = j(docs, "Paradox Interactive/Crusader Kings III");
  fs.cpSync(f.user, data, { recursive: true });
  let g = { ...f.g, docs };
  delete g.user;
  let s = await scan(g, f.db);
  assert.equal(s.userDir.path, data);
  assert.equal(s.userDir.found, true);
  assert.match(s.userDir.source, /Windows Documents folder/);
  assert.ok(
    s.mods.some((m) => m.enabled === true),
    "load order was read",
  );
  assert.ok(s.logs.length > 0, "logs were found");
});

// ---------------------------------------------------------------- A3
test("A3: export overwrites an existing file the OS dialog already confirmed", () => {
  let root = fs.mkdtempSync(j(os.tmpdir(), "ms-exp-")),
    f = j(root, "ModScope.json");
  fs.writeFileSync(f, "old");
  assert.equal(writeExport(f, "json", "new"), f);
  assert.equal(fs.readFileSync(f, "utf8"), "new");
  assert.deepEqual(
    fs.readdirSync(root),
    ["ModScope.json"],
    "no temp file left",
  );
});

test("A3: wrong or missing extension is corrected instead of discarded", () => {
  let root = fs.mkdtempSync(j(os.tmpdir(), "ms-exp-")),
    r = writeExport(j(root, "report"), "html", "<p>x</p>");
  assert.equal(r, j(root, "report.html"));
  assert.equal(writeExport(j(root, "r2.TXT"), "txt", "t"), j(root, "r2.TXT"));
  assert.equal(
    writeExport(j(root, "r3.md"), "json", "{}"),
    j(root, "r3.md.json"),
  );
});

test("A3: unsupported types are refused before anything is written", () => {
  let root = fs.mkdtempSync(j(os.tmpdir(), "ms-exp-"));
  assert.throws(() => writeExport(j(root, "a.exe"), "exe", "x"), /Unsupported/);
  assert.deepEqual(fs.readdirSync(root), []);
});

test("A3: failed rename removes the temp file and keeps the original", () => {
  let root = fs.mkdtempSync(j(os.tmpdir(), "ms-exp-")),
    f = j(root, "keep.json");
  fs.writeFileSync(f, "original");
  assert.throws(() =>
    writeExport(f, "json", "new", {
      ...fs,
      renameSync() {
        throw Error("locked");
      },
    }),
  );
  assert.equal(fs.readFileSync(f, "utf8"), "original");
  assert.deepEqual(fs.readdirSync(root), ["keep.json"]);
});
