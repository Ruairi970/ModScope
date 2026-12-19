// The in-app updater's release choice and checksum parsing (updater.js).
const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("fs"),
  os = require("os"),
  path = require("path"),
  { pick, expected, clean, idle } = require("../updater");

const release = (tag, extra = {}) => ({
  tag_name: tag,
  html_url: "https://github.com/Ruairi970/ModScope/releases/tag/" + tag,
  assets: [
    { name: "ModScope-Setup.exe", browser_download_url: "https://x/setup" },
    { name: "SHA256SUMS.txt", browser_download_url: "https://x/sums" },
  ],
  ...extra,
});

test("offers only a newer, final release", () => {
  assert.equal(pick(release("v0.3.5"), "0.3.5"), null);
  assert.equal(pick(release("v0.3.4"), "0.3.5"), null);
  assert.equal(pick(release("v0.4.1", { prerelease: true }), "0.3.5"), null);
  assert.equal(pick(release("v0.4.1", { draft: true }), "0.3.5"), null);
  assert.equal(pick({ tag_name: "nightly" }, "0.3.5"), null);
  assert.equal(pick(null, "0.3.5"), null);
  const o = pick(release("v0.3.12"), "0.3.5");
  assert.equal(o.version, "0.3.12");
  assert.equal(o.setup, "https://x/setup");
  assert.equal(o.sums, "https://x/sums");
});

test("a release without the installer has no setup link", () => {
  const o = pick(release("v1.0.1", { assets: [] }), "0.3.5");
  assert.equal(o.setup, undefined);
  assert.match(o.page, /releases\/tag\/v1\.0\.1$/);
});

test("reads the installer hash from SHA256SUMS.txt", () => {
  const a = "a".repeat(64),
    b = "B".repeat(64);
  const sums = a + "  ModScope-win-x64.zip\r\n" + b + " *ModScope-Setup.exe\n";
  assert.equal(expected(sums, "ModScope-Setup.exe"), "b".repeat(64));
  assert.equal(expected(sums, "ModScope-win-x64.zip"), a);
  assert.equal(expected(sums, "Other.exe"), null);
});

test("old update folders are removed; a fresh one is kept", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "upd-")),
    old = path.join(tmp, "modscope-update-old"),
    fresh = path.join(tmp, "modscope-update-new"),
    other = path.join(tmp, "something-else");
  for (const d of [old, fresh, other]) fs.mkdirSync(d);
  const now = Date.now();
  fs.utimesSync(old, new Date(now - 2 * 3600e3), new Date(now - 2 * 3600e3));
  assert.equal(clean(tmp, now), 1);
  assert.deepEqual(fs.readdirSync(tmp).sort(), [
    "modscope-update-new",
    "something-else",
  ]);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("the update waits while a write job runs", async () => {
  let left = 3,
    waits = 0;
  await idle(
    () => (left-- > 0 ? "modlist-apply" : ""),
    async () => waits++,
  );
  assert.equal(waits, 3);
  await idle(undefined, async () => waits++);
  assert.equal(waits, 3);
});
