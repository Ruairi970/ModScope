// Only generated launcher inputs are changed by the test driver. Outcomes simulate a pair interaction.
module.exports = async ({
  win,
  click,
  visit,
  scan,
  start,
  close,
  snap,
  f,
  config,
  original,
  dialogPath,
}) => {
  const fs = require("node:fs"),
    p = require("node:path"),
    assert = require("node:assert/strict");
  const c = (key, i) => click("guide-" + key, i);
  const wait = async (selector) => win().locator(selector).first().waitFor();
  const text = () => win().locator("section").innerText();
  const apply = (ids) =>
    f.put(
      config,
      JSON.stringify({ enabled_mods: ids.map((i) => "mod/ugc_" + i + ".mod") }),
    );
  // Use an isolated ordered list in ModScope, and a deliberately different fixture on disk.
  const file = p.join(f.root, "guided.txt");
  f.put(file, "1\n2\n3");
  await visit(11);
  await dialogPath(f.user);
  await click("user");
  await win().getByText(f.user, { exact: false }).first().waitFor();
  await visit(4);
  await dialogPath(file);
  await click("loadList");
  await click("readList");
  await scan("confirmList");
  await visit(0);
  await c("new");
  await win().locator("#problem").selectOption("4");
  await win()
    .locator("#steps")
    .fill("Trigger royal.101 in the copied campaign");
  await c("create");
  await wait("#groups");
  assert.match(await text(), /royal.101/);
  await snap("investigation");
  await win().locator("#groups").scrollIntoViewIfNeeded();
  await snap("grouped");
  await c("view");
  await c("lab");
  await win().locator("#strategy").selectOption("2");
  await c("begin");
  await wait("[data-a=guide-verify]");
  await c("verify");
  await win().getByText("Mismatch", { exact: true }).waitFor();
  await c("answer", 1);
  // The sticky error also carries the message in its details, so match the toast text.
  await win()
    .locator("footer > span")
    .getByText(/Verify or confirm/)
    .waitFor();
  const auto = async (ids, outcome) => {
    apply(ids);
    await c("verify");
    await win().getByText("Automatically verified", { exact: true }).waitFor();
    await c("answer", outcome);
    await win()
      .getByText("Automatically verified", { exact: true })
      .waitFor({ state: "detached" });
  };
  await auto([1, 2, 3], 1);
  await snap("differential");
  await close();
  await start();
  await visit(5);
  await wait("[data-a=guide-verify]");
  assert.match(await text(), /Trial 2/);
  await auto([1], 1);
  await win().locator("summary").filter({ hasText: "#2 · Fail" }).click();
  await win().locator("#correct1").selectOption("0");
  await c("correct", 1);
  await c("revise");
  await wait("[data-a=guide-verify]");
  apply([1, 2]);
  await c("bulk");
  await win().locator(".task:checked").first().waitFor();
  await c("manual");
  await c("confirm");
  await win().getByText("Manually confirmed", { exact: true }).waitFor();
  await c("answer", 0);
  await win()
    .getByText("Manually confirmed", { exact: true })
    .waitFor({ state: "detached" });
  await auto([1, 3], 0);
  await c("compare");
  await win().getByText("Trial comparison").waitFor();
  await click("close");
  await auto([1, 2, 3], 1);
  assert.match(await text(), /Reproduced in testing/);
  await c("summary");
  await snap("conclusion");
  assert.match(await win().locator("dialog").innerText(), /Kingdom 3/);
  await c("backSummary");
  const output = p.join(f.root, "history.json");
  await dialogPath(output);
  await c("export");
  await c("private");
  await win()
    .getByText(/Export saved/)
    .waitFor();
  const j = JSON.parse(fs.readFileSync(output));
  assert.equal(j.test.audit.length, 1);
  assert.equal(j.test.history.length, 5);
  assert.equal(j.test.history[2].verification, "Manually confirmed");
  assert.equal(j.test.history[3].verification, "Automatically verified");
  assert.equal(j.log.groups[0].count, 2);
  assert.deepEqual(j.test.base, [0]);
  assert.deepEqual(j.conclusion.suspects, [["Kingdom 2", "Kingdom 3"]]);
  f.put(config, original);
  f.put(p.join(f.content, "3/events/3.txt"), "another.1 = { }");
  await scan("full");
  await wait("#groups");
  assert.match(await text(), /Rescan •/);
  await c("working");
  await c("worked");
  await visit(5);
  assert.match(await text(), /Invalidated/);
  assert.deepEqual(fs.readFileSync(config), original);
  console.log(
    "Guided workflow passed including verified trials, correction, pair isolation, restart, rescan and working snapshot",
  );
};
