// Synthetic UI acceptance test. Only OS file dialogs are redirected. All actions
// use the real Electron window, the sandboxed renderer, IPC and production workers.
const { _electron } = require("playwright-core"),
  fs = require("node:fs"),
  p = require("node:path"),
  assert = require("node:assert/strict"),
  f = require("./fixture")(),
  shots = process.env.MODSCOPE_SHOTS || p.join(f.root, "screens"),
  list = p.join(f.root, "list.txt"),
  invalid = p.join(f.root, "invalid.txt"),
  report = p.join(f.root, "report.json"),
  config = p.join(f.user, "dlc_load.json"),
  original = fs.readFileSync(config),
  ids = [2, 1, 3];
for (let id = 10; id < 157; id++) {
  f.put(p.join(f.content, String(id), "descriptor.mod"), "name=Extra" + id);
  ids.push(id);
}
f.put(list, ids.join("\n"));
// One heavy texture for the Lean textures tab.
f.put(
  p.join(f.content, "1", "gfx/models/ui_test/big_diffuse.dds"),
  require("../core/textures/dds").make({
    width: 4096,
    height: 4096,
    mips: 13,
    format: "BC3",
  }),
);
f.put(invalid, "3\n3\nUnknownProvider");
let app, w;
const errors = [];
function click(a, i) {
  return w
    .locator('[data-a="' + a + '"]' + (i == null ? "" : '[data-i="' + i + '"]'))
    .first()
    .click();
}
async function visit(i) {
  // The sidebar groups views into sections; open the section, then its tab.
  const first = await w.evaluate((i) => groupOf(i)[2][0], i);
  await click("nav", first);
  if (first !== i) await click("nav", i);
}
// Lean textures: the Measure and Settings trial panels stay once a plan exists,
// and the tab is hidden for games other than Crusader Kings III.
async function leanChecks() {
  await w.getByRole("heading", { name: "Measure a launch" }).waitFor();
  await w.getByRole("heading", { name: "Texture settings trial" }).waitFor();
  const shown = await w.evaluate(() => {
    let was = [page, s.gameId, g.id],
      out = {};
    page = 3;
    out.ck3 = tabs().includes("Lean textures");
    s.gameId = g.id = "294100";
    out.other = tabs().includes("Lean textures");
    [page, s.gameId, g.id] = was;
    return out;
  });
  assert.deepEqual(shown, { ck3: true, other: false });
  // A plan that saves nothing shows an empty state and disables Build.
  await w.evaluate(() => {
    d.lean.real = d.lean.plan;
    d.lean.plan = { ...d.lean.plan, mods: [] };
    render();
  });
  await w.getByText(/Nothing to shrink at 2048 px/).waitFor();
  assert.ok(await w.locator('[data-a="lean-build"]').isDisabled());
  await w.evaluate(() => {
    d.lean.plan = d.lean.real;
    delete d.lean.real;
    render();
  });
  assert.ok(!(await w.locator('[data-a="lean-build"]').isDisabled()));
}
// Backups & testing: counts and the halving search follow the list actually
// written, even when the rescan no longer resolves a switched-off mod's needs;
// "Keep this list" puts the saved Load Order checklist back; mods outside the
// list are offered.
async function modlistChecks(live, ids) {
  const written = () =>
    JSON.parse(fs.readFileSync(live, "utf8")).enabled_mods.length;
  await visit(15);
  await w.getByText("Halving search").waitFor();
  // The last mod needs the first, which is in the half that goes off. The scan
  // fixture has no real requirement, so the next rescan forgets it.
  await w.evaluate((ids) => {
    const at = (x) => s.mods.findIndex((m) => m.workshop === String(x));
    s.mods[at(ids[ids.length - 1])].needs = [at(ids[0])];
    g.order = ["checklist-marker"];
  }, ids);
  await click("ml-search");
  await w.getByText(/150 suspects left, 76 of them off now/).waitFor();
  assert.equal(written(), 74);
  await w.getByText(/^74 on$/).waitFor();
  await w.getByText(/^76 off$/).waitFor();
  // The dependant was off, so "gone" keeps it as a suspect, and it still goes
  // off with the first mod, from the requirement saved when the test started.
  await click("ml-gone");
  await w.getByText(/76 suspects left, 39 of them off now/).waitFor();
  await w.getByText(/^39 off$/).waitFor();
  await click("ml-search-stop");
  await click("ml-end");
  assert.deepEqual(await w.evaluate(() => [g.order, d.modlist.testing]), [
    ["checklist-marker"],
    null,
  ]);
  // Mods the test switched off are now outside the game's list, and offered.
  await w.getByText(/installed mods not in your list/).waitFor();
  await w.evaluate(() => (g.order = undefined));
}
async function dialogPath(path) {
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ filePaths: [file] });
    dialog.showSaveDialog = async () => ({ filePath: file });
  }, path);
}
async function start(empty = false) {
  app = await _electron.launch({
    args: ["--no-sandbox", "--disable-gpu", process.env.TEST_APP || "."],
    env: {
      ...process.env,
      HOME: f.root,
      STEAM_PATH: empty ? "" : f.root,
      MODSCOPE_DATA: p.join(f.root, empty ? "empty-state" : "state"),
    },
  });
  w = await app.firstWindow();
  w.setDefaultTimeout(9500);
  w.on("pageerror", (e) => errors.push(e.message));
  if (empty) return w.getByText("Find your games").waitFor();
  // A fresh data folder opens first-run setup with the only supported game preselected.
  await w.locator("#game, .welcome").first().waitFor();
  if (await w.locator(".welcome").count()) {
    await snap("welcome");
    return assert.match(
      await w.locator(".choice.active").innerText(),
      /Test Kingdom/,
    );
  }
  assert.match(await w.locator("#game").innerText(), /Test Kingdom/);
}
async function snap(name, width = 1366, height = 768) {
  await app.evaluate(
    ({ BrowserWindow }, [width, height]) =>
      BrowserWindow.getAllWindows()[0].setContentSize(width, height),
    [width, height],
  );
  await w.waitForFunction(
    ([a, b]) => innerWidth === a && innerHeight === b,
    [width, height],
  );
  await w.screenshot({ path: p.join(shots, name + ".png") });
  assert.ok(
    await w.evaluate(
      () =>
        document.body.scrollWidth <= innerWidth &&
        document.querySelector("section").scrollWidth <=
          document.querySelector("section").clientWidth + 1,
    ),
    "Horizontal overflow " + name,
  );
}
async function scan(a) {
  await click(a);
  await w.locator("footer").filter({ hasText: "reused" }).waitFor();
}
(async () => {
  fs.mkdirSync(shots, { recursive: true });
  console.log("Synthetic workspace", f.root, "screenshots", shots);
  try {
    await start(true);
    // Optional metadata and broken paths should never block manual analysis.
    const manual = p.join(f.root, "Manual");
    fs.mkdirSync(p.join(manual, "mods"), { recursive: true });
    await dialogPath(manual);
    await click("manual");
    await w.locator("#appid").fill("not a number");
    await click("add");
    await w
      .locator("dialog")
      .getByText(/numeric Steam ID/)
      .waitFor();
    await w.locator("#appid").fill("");
    await click("add");
    await w.getByText(/Steam wasn't found/).waitFor();
    await snap("welcome-no-steam");
    await w.getByText("Scan Manual").waitFor();
    await scan("scan");
    await w.getByText("No installed mods detected").waitFor();
    const unreadableLog = p.join(f.root, "bad.log");
    f.put(unreadableLog, Buffer.from("bad\0binary"));
    await visit(6);
    await dialogPath(unreadableLog);
    await click("log");
    await w.getByText(/appears binary/).waitFor();
    f.put(p.join(manual, "mods", "Broken", "item.json"), "{");
    await visit(0);
    await scan("full");
    await w.getByText(/Partial coverage/).waitFor();
    await app.close();
    await start();
    await w.evaluate(() => {
      window.scanStatus = [];
      const footer = document.querySelector("footer");
      new MutationObserver(() =>
        window.scanStatus.push(footer.textContent),
      ).observe(footer, { childList: true, subtree: true });
    });
    await scan("scan");
    await w.getByText("Analysis coverage").waitFor();
    assert.ok(
      await w.evaluate(() =>
        window.scanStatus.some(
          (t) => t.includes("files") && t.includes("Cancel"),
        ),
      ),
      "No progress observed",
    );
    for (let i = 0; i < 12; i++) await visit(i);
    await visit(2);
    await click("next");
    await click("prev");
    await click("mod");
    await click("close");
    await visit(4);
    await dialogPath(invalid);
    await click("loadList");
    await click("readList");
    await w.getByText(/Resolve these entries/).waitFor();
    assert.equal(await w.locator('[data-a="confirmList"]').count(), 0);
    await click("close");
    await dialogPath(list);
    await click("loadList");
    await click("readList");
    await w.getByText(/Enable these 150 mods/).waitFor();
    await scan("confirmList");
    await w.locator('[data-a="undoList"]').waitFor();
    assert.equal(await w.locator(".on:checked").count(), 150);
    await click("suggest");
    await w.getByText("Suggested order preview").waitFor();
    assert.match(
      await w.locator("dialog tbody tr").first().innerText(),
      /Kingdom 1/,
    );
    await click("close");
    // Optimise is read-only: the report must not touch the activation file.
    await visit(13);
    await click("optimise-run");
    await w.getByText(/Optimise report ready/).waitFor();
    await w.locator(".optimise").first().waitFor();
    await snap("optimise");
    assert.deepEqual(fs.readFileSync(config), original);
    // Tick Lab (CK3): read-only scan, then one benchmark run.
    await click("optimise-tick-run");
    await w.getByText(/Tick Lab scan ready/).waitFor();
    await w.locator("#tick-secs").fill("900");
    await click("optimise-tick-add");
    await w.getByText(/1 \(need 3\)/).waitFor();
    await snap("ticklab");
    assert.deepEqual(fs.readFileSync(config), original);
    // Patch Builder: plan, answer the one choice, build into a new folder, remove.
    await visit(14);
    await click("patch-enable");
    await click("patch-plan");
    await w.getByText(/operations planned/).waitFor();
    await patchChecks();
    await w.locator("[data-patch-choice]").first().selectOption({ index: 1 });
    await click("patch-toggle", 0);
    const patchOut = p.join(f.root, "patch-out");
    fs.mkdirSync(patchOut);
    await dialogPath(patchOut);
    await click("patch-build");
    await w.getByText(/Patch built and verified/).waitFor();
    await snap("patch-builder");
    assert.deepEqual(fs.readFileSync(config), original);
    await click("patch-status");
    await w.locator("span.good", { hasText: "Current" }).waitFor();
    await click("patch-remove", 0);
    await click("patch-remove-confirm", 0);
    await w.getByText(/Patch removed/).waitFor();
    assert.deepEqual(fs.readdirSync(patchOut), []);
    // Lean textures: turn on, plan a fake library, see the summary. Read-only.
    await visit(16);
    await click("lean-enable");
    await click("lean-plan");
    await w.getByText(/texture planned/).waitFor();
    await w.getByText(/could cut about/).waitFor();
    assert.match(await w.locator(".big").innerText(), /16\.0 MB/);
    await snap("lean-textures");
    await leanChecks();
    assert.deepEqual(fs.readFileSync(config), original);
    const leanOut = p.join(f.root, "lean-out");
    fs.mkdirSync(leanOut);
    await dialogPath(leanOut);
    await click("lean-build");
    await click("lean-build-go");
    await w.getByText(/Lean mod built and verified/).waitFor();
    assert.ok(
      fs.existsSync(
        p.join(
          leanOut,
          "ModScope-Lean-Textures/gfx/models/ui_test/big_diffuse.dds",
        ),
      ),
    );
    await snap("lean-built");
    await click("lean-status");
    await w.locator("span.good", { hasText: "Current" }).waitFor();
    await click("lean-remove", 0);
    await click("lean-remove-confirm", 0);
    await w.getByText(/Lean mod removed/).waitFor();
    assert.deepEqual(fs.readdirSync(leanOut), []);
    assert.deepEqual(fs.readFileSync(config), original);
    // Launch speed: a measured run shows its limits; checking the PC changes nothing.
    await visit(17);
    await w.getByRole("heading", { name: "Check this PC" }).waitFor();
    await w.evaluate(() => {
      Launch.st().measure = {
        windows: true,
        live: null,
        runs: [
          {
            id: "r1",
            label: "baseline",
            game: String(g.id),
            time: Date.now(),
            ended: "idle",
            timeToIdle: 300,
            menuAt: 290,
            duration: 360,
            commitPeak: 8 * 1024 ** 3,
            read: 2 * 1024 ** 3,
            cores: 16,
            totals: {
              engine: 150,
              disk: 40,
              antivirus: 90,
              waiting: 0,
              light: 10,
            },
            phases: [
              {
                name: "Script database",
                seconds: 150,
                label: "engine",
                cpu: 3.5,
                read: 4,
                disk: 5,
                av: 0.1,
              },
              {
                name: "Mounting mods and listing files",
                seconds: 90,
                label: "antivirus",
                cpu: 1.1,
                read: 190,
                disk: 30,
                av: 1,
              },
            ],
            buckets: [],
          },
        ],
      };
      render();
    });
    await w
      .getByRole("heading", { name: "What limited the last launch" })
      .waitFor();
    await w.locator(".launch-bar").waitFor();
    await snap("launch-speed");
    await click("launch-check");
    await w.getByText(/Checked\. Nothing was changed/).waitFor();
    assert.deepEqual(fs.readFileSync(config), original);
    await visit(8);
    await w.locator("#profile").fill("Stable session");
    await click("capture");
    await click("Working");
    await w
      .getByText(/Stable session.*Known working.*Selected/)
      .first()
      .waitFor();
    await visit(3);
    await click("graph");
    await w.locator("#lookup").fill("Kingdom");
    await click("close");
    await w.locator("#search").fill("royal.101");
    await w.locator("#category").selectOption({ label: "Definitions" });
    await click("finding");
    await w.getByText("Technical evidence").click();
    await w.locator("dialog details[open] pre").waitFor();
    assert.match(
      await w.locator("dialog details pre").innerText(),
      /royal.101/,
    );
    await w.locator("#label").selectOption({ label: "Investigating" });
    await click("label");
    await w
      .locator("section")
      .getByText(/Your label.*Investigating/)
      .waitFor();
    await w.locator("#category").selectOption({ label: "Files" });
    await w.locator("#search").fill("common/a.txt");
    await click("finding");
    await click("diff");
    await w.getByText("Text comparison").waitFor();
    assert.match(await w.locator("dialog").innerText(), /test = 2/);
    await click("close");
    await visit(6);
    await dialogPath(f.log);
    await click("log");
    await w.getByText(/2×/).waitFor();
    await w.getByText("Possible associations").waitFor();
    await w.locator("#symptom").fill("Crash after event");
    await click("symptom");
    await w.getByText(/These are leads/).waitFor();
    assert.match(await w.locator("section").innerText(), /Kingdom 1/);
    await snap("crash");
    await visit(0);
    await w.locator("footer").waitFor({ state: "hidden" });
    await snap("dashboard");
    await snap("dashboard-large", 1920, 1080);
    // Change synthetic content in place. A reviewed finding must resurface.
    f.put(
      p.join(f.content, "3/events/3.txt"),
      "royal.101 = { trait = absent_trait value = 350 }",
    );
    await scan("full");
    await visit(3);
    await w.locator("#search").fill("royal.101");
    await w.locator('[data-a="finding"]').first().waitFor();
    assert.doesNotMatch(
      await w.locator("section").innerText(),
      /Your label.*Investigating/,
    );
    await snap("changed");
    await visit(8);
    await click("Compare");
    await w.getByText("Changes since Stable session").waitFor();
    assert.match(
      await w.locator("dialog pre").innerText(),
      /Changed files.*Kingdom 3/,
    );
    await click("close");
    await visit(9);
    await w.getByText(/What changed since/).waitFor();
    await visit(10);
    await w.locator("#format").selectOption("1");
    await dialogPath(report);
    await click("report");
    await w.getByText("Export saved.").waitFor();
    const exported = JSON.parse(fs.readFileSync(report, "utf8"));
    assert.equal(exported.profile, "Stable session");
    assert.equal(exported.mods.filter((m) => m.enabled).length, 150);
    assert.equal(exported.evidence[0][1], 2);
    assert.ok(!JSON.stringify(exported).includes(f.root), "Leaked local path");
    await uiChecks();
    await visit(5);
    await click("start");
    await w.locator("#manualCheck").check();
    await click("answer", 0);
    await w.getByText(/Trials recorded 1/).waitFor();
    const firstPid = app.process().pid;
    await app.close();
    await start();
    assert.notEqual(app.process().pid, firstPid);
    await w.getByText(/Profile Stable session/).waitFor();
    await visit(4);
    assert.equal(await w.locator(".on:checked").count(), 150);
    await visit(5);
    await w.getByText(/Trials recorded 1/).waitFor();
    await visit(6);
    await w.getByText(/2×/).waitFor();
    assert.equal(await w.locator("#symptom").inputValue(), "Crash after event");
    // Cancel a scan, then verify prior evidence.
    for (let i = 0; i < 1600; i++)
      f.put(p.join(f.content, "3", String(i) + ".dat"), Buffer.alloc(1024));
    await visit(0);
    const beforeCancellation = await w.locator("section").innerText();
    await click("full");
    await click("cancel");
    await w
      .locator("footer")
      .filter({ hasText: /stopped/ })
      .waitFor();
    await w.getByText(/Profile Stable session/).waitFor();
    assert.equal(await w.locator("section").innerText(), beforeCancellation);
    assert.deepEqual(fs.readFileSync(config), original);
    // Backups & testing: turn half the mods off in the game's list, then restore it.
    // The game reads dlc_load.json from Documents; give it the same 150-mod list.
    const live = p.join(
      f.root,
      "Paradox Interactive/Crusader Kings III/dlc_load.json",
    );
    f.put(
      live,
      JSON.stringify({ enabled_mods: ids.map((x) => "mod/ugc_" + x + ".mod") }),
    );
    const liveOriginal = fs.readFileSync(live);
    await visit(15);
    await w.getByText("Halving search").waitFor();
    await click("ml-search");
    await w.getByText("Test list applied").waitFor();
    await w.getByText(/150 suspects left, 75 of them off now/).waitFor();
    assert.equal(
      JSON.parse(fs.readFileSync(live, "utf8")).enabled_mods.length,
      75,
    );
    await snap("backups-testing");
    // The error still happens with these off: the cause is in the 75 still on.
    await click("ml-still");
    await w.getByText(/75 suspects left, 38 of them off now/).waitFor();
    assert.equal(
      JSON.parse(fs.readFileSync(live, "utf8")).enabled_mods.length,
      112,
    );
    await visit(0);
    await w.getByText(/Test mod list applied: 38 of 150/).waitFor();
    await click("nav", 15);
    await click("ml-restore-test");
    await w
      .locator("footer")
      .filter({ hasText: "full mod list is back" })
      .waitFor();
    assert.deepEqual(fs.readFileSync(live), liveOriginal);
    assert.deepEqual(fs.readFileSync(config), original);
    await w
      .getByText(/Before test/)
      .first()
      .waitFor();
    await modlistChecks(live, ids);
    fs.rmSync(live);
    await require("./guided-ui")({
      win: () => w,
      click,
      visit,
      scan,
      start,
      close: () => app.close(),
      snap,
      f,
      config,
      original,
      dialogPath,
    });
    await storageChecks();
    assert.deepEqual(errors, []);
    console.log(
      "Desktop workflow passed including full process restart, cancellation and review invalidation",
    );
  } catch (e) {
    if (w && !w.isClosed()) {
      console.log((await w.locator("body").innerText()).slice(0, 2200), errors);
      await w.screenshot({ path: p.join(shots, "failure.png") });
    }
    throw e;
  } finally {
    if (app) await app.close();
  }
})();
// Storage is split per game (scan, history, cases, sessions, ui), and an old
// single record is migrated once, with investigation copies slimmed and capped.
async function storageChecks() {
  const r = await w.evaluate(async () => {
    const all = () =>
      new Promise((res) => {
        const tx = db.transaction("data"),
          q = tx.objectStore("data").getAllKeys();
        tx.oncomplete = () => res(q.result);
      });
    const live = await all(),
      old = "/old-game",
      row = { key: "k", id: "i", title: "t", severity: "Low", ids: [0] };
    await storage(old, {
      profiles: [],
      ignored: ["a"],
      history: [{ time: 1, mods: [] }],
      sessions: [],
      scan: { time: 5, findings: [] },
      cases: [
        {
          id: "c",
          closed: true,
          scans: Array.from({ length: 8 }, (_, n) => ({
            n,
            findings: [{ ...row, details: [1], action: "x" }],
          })),
        },
      ],
    });
    const rec = await record(old);
    const [ui, scan, cases, gone] = await readKeys(
      ["ui:", "scan:", "cases:", ""].map((p) => p + old),
    );
    return {
      live: ["ui:", "scan:", "history:", ""].map((p) =>
        live.includes(p + g.dir),
      ),
      ignored: ui.ignored,
      scanTime: scan.time,
      scans: cases[0].scans.map((x) => x.n),
      row: cases[0].scans[0].findings[0],
      memory: rec.ignored,
      gone: gone === undefined,
    };
  });
  assert.deepEqual(r, {
    live: [true, true, true, false],
    ignored: ["a"],
    scanTime: 5,
    scans: [0, 3, 4, 5, 6, 7],
    row: { key: "k", id: "i", title: "t", severity: "Low", ids: [0] },
    memory: ["a"],
    gone: true,
  });
}
// Patch Builder choices name their mods, not their Workshop IDs.
async function patchChecks() {
  const labels = await w.locator("[data-patch-choice] option").allInnerTexts();
  const use = labels.filter((x) => /^Use • /.test(x));
  assert.ok(use.length, labels.join(" | "));
  for (const x of use) assert.doesNotMatch(x, /• \d+(, \d+)*( \(|$)/, x);
}
// Readable output instead of raw JSON, labels and accessibility (review Phase 7).
async function uiChecks() {
  // Reports: the HTML report reads as HTML; the forum summary has no ids or rule keys.
  await visit(10);
  await w.locator("#format").selectOption("3");
  await w.locator(".report-html h2").first().waitFor();
  assert.doesNotMatch(
    await w.locator(".report-html").innerHTML(),
    /&amp;quot;/,
  );
  await w.locator("#format").selectOption("4");
  const forum = await w.locator("main pre").innerText();
  assert.doesNotMatch(forum, /\b[0-9a-f]{24}\b/);
  assert.doesNotMatch(forum, /dependency\.missing|version\.declared/);
  assert.equal(
    await w.locator("main pre").getAttribute("tabindex"),
    "0",
    "the preview scrolls from the keyboard",
  );
  // Findings: Conflict pairs is a table; Evidence fills its JSON only when opened.
  await visit(3);
  await click("pairs");
  await w.locator("dialog th", { hasText: "Shared findings" }).waitFor();
  await click("close");
  await w.locator('[data-a="finding"]').first().click();
  const lazy = w.locator('dialog details[data-lazy="finding"]');
  assert.equal(await lazy.locator("pre").count(), 0);
  await lazy.locator("summary").click();
  await lazy.locator("pre").waitFor();
  await click("close");
  // Mods: the sorted column says so; the checkbox column has a name.
  await visit(2);
  assert.equal(await w.locator("main th[aria-sort]").count(), 1);
  await w.locator("main th .sr-only", { hasText: "Select" }).waitFor({
    state: "attached",
  });
  // Settings: the rules box is labelled; the version shows what was detected.
  await visit(11);
  assert.equal(
    await w.locator("#rules").getAttribute("aria-label"),
    "Local rules (JSON)",
  );
  assert.equal(await w.locator("#limit").getAttribute("type"), "number");
  // With no game, the sidebar says to add one instead of doing nothing.
  const dead = await w.evaluate(() => {
    const keep = g;
    g = undefined;
    render();
    const n = [...document.querySelectorAll("nav button[disabled]")].map(
      (b) => b.title,
    );
    g = keep;
    render();
    return n;
  });
  assert.ok(dead.length >= 5 && dead.every((x) => x === "Add a game first"));
  // Monitoring logs never hides an error that is still on screen.
  await visit(6);
  await w.evaluate((dir) => {
    s.logs = s.logs?.length ? s.logs : [dir];
    error(new Error("Sticky check"));
  }, f.root);
  await click("watch");
  await w.waitForTimeout(5600);
  assert.match(await w.locator("footer").innerText(), /Sticky check/);
  assert.equal(await w.locator("footer").isVisible(), true);
  await click("watch");
  await click("dismiss");
}
