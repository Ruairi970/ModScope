const assert = require("node:assert/strict"),
  fs = require("fs"),
  p = require("path"),
  f = require("../tests/fixture")(),
  { collect, clean, zip } = require("./collect");
const output = p.join(f.root, "test.zip"),
  fake = p.join(f.root, "report.json");
async function test() {
  f.put(
    f.log,
    fs.readFileSync(f.log, "utf8") +
      "error password=private_message\nerror test@example.org C:\\Users\\Alice\\data\n",
  );
  f.put(
    fake,
    JSON.stringify({
      game: f.g.name,
      mods: [],
      findings: [["error", "a@example.org"]],
      notes: "excluded",
    }),
  );
  let opts = {
    inventory: true,
    analysis: true,
    hashes: true,
    logs: true,
    messages: true,
  };
  const text = await collect({ game: f.g, options: opts, report: fake });
  assert.ok(
    !/private_message|example.org|Alice|excluded/.test(text) &&
      !text.includes(f.root),
  );
  let r = JSON.parse(text);
  assert.equal(r.mods.length, 4);
  assert.equal(r.logs.groups[0].count, 2);
  assert.ok(r.findings.length);
  assert.equal(r.mods[0].order, 1);
  assert.ok(r.mods[0].sha256);
  assert.equal(r.previous.modCount, 0);
  const limited = JSON.parse(
    await collect({ game: f.g, options: { logs: true } }),
  );
  assert.ok(
    !limited.mods && !limited.findings && !limited.logs.groups[0].message,
  );
  assert.equal(clean("Bearer abc"), "[sensitive text removed]");
  fs.writeFileSync(output, zip(text));
  assert.equal(
    require("child_process").execFileSync("unzip", ["-p", output]).toString(),
    text,
  );
  console.log(
    "Fixture, redaction, report, minimal export and ZIP round trip passed",
  );

  const roaming = p.join(f.root, ".config"),
    db = p.join(roaming, "Mario", "IronyModManager", "Database_1.26.json");
  const selected = {
    Game: "CrusaderKings3",
    IsSelected: true,
    Name: "Test Court",
    Mods: ["mod/ugc_1.mod", "mod\\ugc_2.mod", "UGC_3.MOD"],
  };
  function store(rows) {
    f.put(
      db,
      JSON.stringify([
        { Name: "ModCollection", Type: "test", Value: rows },
        { Name: "Preferences", Value: "excluded" },
      ]),
    );
  }
  const run = async (extra = {}) =>
    JSON.parse(
      await collect({
        game: f.g,
        options: { ...opts, irony: true, useIrony: true },
        roaming,
        ...extra,
      }),
    );
  assert.match((await run()).irony.status, /not found/);
  store([selected, selected]);
  assert.match((await run()).irony.status, /Multiple/);
  store([{ ...selected, IsSelected: false }]);
  assert.match((await run()).irony.status, /No selected/);
  store([{ ...selected, Mods: ["missing.mod"] }]);
  assert.equal((await run()).irony.unresolved, 1);
  store([{ ...selected, Mods: ["ugc_1.mod", "ugc_1.mod"] }]);
  assert.equal((await run()).irony.entries[1].status, "Repeated");
  f.put(db, "invalid");
  assert.match((await run()).irony.status, /Could not/);
  store([{ ...selected, Mods: ["ugc_2.mod", "ugc_1.mod", "ugc_3.mod"] }]);
  assert.equal((await run()).irony.comparison, "Same order");
  store([
    selected,
    { ...selected, Game: "Stellaris", Name: "excluded" },
    { ...selected, Name: "excluded", IsSelected: false },
  ]);
  const original = fs.readFileSync(db);
  f.put(p.join(p.dirname(db), "Database_1.9.json"), "{}");
  let test = await run();
  assert.equal(test.irony.collection, "Test Court");
  assert.equal(test.irony.comparison, "Different lists or order");
  assert.deepEqual(
    test.mods.filter((x) => x.enabled).map((x) => x.workshop),
    ["1", "2", "3"],
  );
  assert.ok(!JSON.stringify(test).includes("excluded"));
  assert.equal(
    (await run({ options: { ...opts, irony: true } })).mods[0].workshop,
    "2",
  );
  assert.equal(
    (await run({ roaming: f.root, ironyFile: db })).irony.collection,
    "Test Court",
  );
  assert.deepEqual(original, fs.readFileSync(db));
  console.log(
    "Irony detection, version selection, matching, fallback, comparison and privacy passed",
  );
  if (!process.argv[2]) return;

  const app = await require("playwright-core")._electron.launch({
    args: ["--no-sandbox", "--disable-gpu", process.argv[2]],
    env: {
      ...process.env,
      HOME: f.root,
      XDG_CONFIG_HOME: roaming,
      STEAM_PATH: f.root,
    },
  });
  try {
    const w = await app.firstWindow();
    w.setDefaultTimeout(8000);
    w.on("pageerror", (e) => console.error(e.message));
    await w.waitForFunction(() =>
      document.querySelector("#game").value.includes("Test Kingdom"),
    );
    await app.evaluate(
      ({ dialog }, [user, file]) => {
        dialog.showOpenDialog = async () => ({ filePaths: [user] });
        dialog.showSaveDialog = async () => ({ filePath: file });
      },
      [f.user, output + ".zip"],
    );
    await w.click("summary");
    await w.click("#user");
    await w.locator("#paths").getByText(/user/).waitFor();
    await w.click("summary");
    await w.click("#collect");
    await w.locator("#preview").waitFor();
    let body = await w.inputValue("#preview");
    assert.equal(JSON.parse(body).irony.collection, "Test Court");
    assert.match(await w.innerText("#ironResult"), /Different lists/);
    assert.equal(JSON.parse(body).mods[0].workshop, "1");
    assert.equal(JSON.parse(body).logs.groups[0].count, 2);
    assert.ok(await w.isDisabled("#export"));
    await w.check("#approve");
    await w.click("#export");
    await w.getByText(/Saved •/).waitFor();
    assert.equal(
      require("child_process")
        .execFileSync("unzip", ["-p", output + ".zip"])
        .toString(),
      body,
    );
    await w.uncheck("#inventory");
    assert.ok(await w.isHidden("#review"));
    console.log("Packaged UI preview, approval, save, invalidation passed");
  } finally {
    await app.close();
  }
}
test().finally(() => fs.rmSync(f.root, { recursive: true, force: true }));
