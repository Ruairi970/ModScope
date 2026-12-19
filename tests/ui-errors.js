// UI harness for A1 display, A3 export toast and A4 sticky errors.
// Loads the real ui/ files in plain Chromium with a stubbed window.api. This does NOT run
// Electron, the sandbox or the preload bridge (tests/ui.js does that), so it is a logic
// and DOM check only.
const { chromium } = require("playwright-core"),
  http = require("http"),
  fs = require("fs"),
  p = require("path"),
  assert = require("node:assert/strict");
const root = p.join(__dirname, "../ui"),
  types = {
    ".html": "text/html",
    ".js": "text/javascript",
    ".css": "text/css",
  };
const server = http.createServer((req, res) => {
  let f = p.join(root, req.url === "/" ? "index.html" : req.url.split("?")[0]);
  if (!f.startsWith(root) || !fs.existsSync(f)) return res.writeHead(404).end();
  res
    .writeHead(200, {
      "content-type": types[p.extname(f)] || "text/plain",
      // Same policy as ui/index.html's meta tag is enforced by the page itself.
    })
    .end(fs.readFileSync(f));
});
(async () => {
  await new Promise((r) => server.listen(0, r));
  const browser = await chromium.launch(
      process.env.CHROMIUM_PATH
        ? { executablePath: process.env.CHROMIUM_PATH }
        : {},
    ),
    page = await (
      await browser.newContext({
        permissions: ["clipboard-read", "clipboard-write"],
      })
    ).newPage(),
    failures = [];
  await page.clock.install();
  await page.addInitScript(() => {
    window.__calls = [];
    window.api = {
      call: async (op, arg) => {
        window.__calls.push([op, arg]);
        if (op === "discover") return { games: [], errors: [] };
        if (op === "export") return "C:\\Users\\me\\Documents\\ModScope.json";
      },
      progress() {},
      path: (f) => f.name,
    };
  });
  page.on("pageerror", (e) => failures.push(e.message));
  await page.goto("http://localhost:" + server.address().port + "/");
  await page.waitForFunction(() => typeof error === "function" && !!db);
  const foot = page.locator("footer");

  // A4: a plain notice fades after 6 s, an error does not.
  await page.evaluate(() => toast("Plain notice"));
  await page.clock.runFor(6500);
  assert.equal(await foot.isHidden(), true, "plain toast hides");

  await page.evaluate(() =>
    error(
      Object.assign(
        new Error(
          "Error invoking remote method 'call': Error: Scan failed: disk gone",
        ),
        {
          stack:
            "Error: Scan failed: disk gone\n    at scan (core/scan.js:1:1)",
        },
      ),
    ),
  );
  await page.clock.runFor(60000);
  assert.equal(await foot.isVisible(), true, "error persists after 60 s");
  assert.match(await foot.textContent(), /Scan failed: disk gone/);
  assert.doesNotMatch(
    await foot.locator("span").first().textContent(),
    /Error invoking remote method/,
    "IPC prefix stripped from headline",
  );
  assert.ok(await foot.locator('[data-a="copy"]').isVisible());
  assert.ok(await foot.locator('[data-a="dismiss"]').isVisible());

  // Details are collapsed until opened, and contain the stack.
  assert.equal(await foot.locator("details").evaluate((d) => d.open), false);
  await foot.locator("summary").click();
  assert.match(
    await foot.locator("pre").textContent(),
    /at scan \(core\/scan\.js/,
  );

  // Copy details.
  await foot.locator('[data-a="copy"]').click();
  await page.waitForFunction(
    () =>
      document.querySelector('footer [data-a="copy"]')?.textContent ===
      "Copied",
  );
  let clip = await page.evaluate(() => navigator.clipboard.readText());
  assert.match(clip, /Message: Scan failed: disk gone/);
  assert.match(clip, /at scan \(core\/scan\.js/);

  // Errors are escaped, not injected.
  await page.evaluate(() =>
    error(new Error("<img src=x onerror=window.__x=1>")),
  );
  assert.equal(await page.evaluate(() => window.__x), undefined);
  assert.equal(await foot.locator("img").count(), 0);

  // Dismiss.
  await foot.locator('[data-a="dismiss"]').click();
  assert.equal(await foot.isHidden(), true);

  // A3: export toast shows the saved path and a working Reveal button.
  await page.evaluate(() => output("{}", "json"));
  await foot.waitFor();
  assert.match(
    await foot.textContent(),
    /Export saved\. C:\\Users\\me\\Documents\\ModScope\.json/,
  );
  await foot.locator('[data-a="reveal"]').click();
  assert.deepEqual(await page.evaluate(() => window.__calls.at(-1)), [
    "reveal",
    undefined,
  ]);

  // A1: the data folder panel shows the source, the candidates and a missing-folder warning.
  let html = await page.evaluate(() =>
    userFolder({
      path: "D:\\OneDrive\\Documents\\Paradox Interactive\\Crusader Kings III",
      found: true,
      source: "Windows Documents folder",
      candidates: [
        {
          path: "D:\\OneDrive\\Documents\\Paradox Interactive\\Crusader Kings III",
          exists: true,
          source: "Windows Documents folder",
        },
        {
          path: "C:\\Users\\me\\Documents\\Paradox Interactive\\Crusader Kings III",
          exists: false,
          source: "Default Documents folder",
        },
      ],
    }),
  );
  assert.match(html, /Data folder:/);
  assert.match(html, /Windows Documents folder/);
  assert.match(html, /missing C:/);
  assert.match(
    await page.evaluate(() =>
      userFolder({ path: "X", found: false, source: "s", candidates: [] }),
    ),
    /not found\. Use Change data folder/,
  );
  assert.equal(await page.evaluate(() => userFolder(undefined)), "");

  assert.deepEqual(failures, [], "no uncaught page errors");
  await browser.close();
  server.close();
  console.log("ui-errors: all checks passed (plain Chromium, stubbed api)");
})().catch(async (e) => {
  console.error(e);
  process.exit(1);
});
