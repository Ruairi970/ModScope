const test = require("node:test"),
  assert = require("node:assert/strict");
const W = require("../core/workshop");

test("Workshop lookup batches IDs and reads each item's state", async () => {
  const sent = [];
  const fake = async (url, o) => {
    const body = new URLSearchParams(o.body),
      n = +body.get("itemcount");
    sent.push(n);
    const list = [];
    for (let i = 0; i < n; i++) {
      const id = body.get("publishedfileids[" + i + "]");
      list.push(
        id === "2"
          ? { publishedfileid: id, result: 9 }
          : {
              publishedfileid: id,
              result: 1,
              title: "Mod " + id,
              time_updated: id === "3" ? 2000 : 500,
              file_size: "10",
              consumer_app_id: id === "4" ? 294100 : 1158310,
              banned: id === "5" ? 1 : 0,
            },
      );
    }
    return {
      ok: true,
      json: async () => ({ response: { publishedfiledetails: list } }),
    };
  };
  const ids = Array.from({ length: 150 }, (_, i) => String(i + 1));
  const info = await W.lookup([...ids, "1", "bad"], fake);
  assert.deepEqual(sent, [100, 50]);
  assert.equal(info["2"].found, false);
  assert.equal(info["3"].updated, 2000);
  const mods = [
    { name: "One", workshop: "1", updated: 500, enabled: true },
    { name: "Two", workshop: "2", updated: 500, enabled: true },
    { name: "Three", workshop: "3", updated: 1000, enabled: false },
    { name: "Four", workshop: "4", updated: 500 },
    { name: "Five", workshop: "5", updated: 500 },
    { name: "Local", workshop: "", updated: 1 },
  ];
  const rows = W.review(mods, info, "1158310", 600 * 1000);
  assert.deepEqual(
    rows.map((x) => [x.name, x.level]),
    [
      ["Five", 0],
      ["Two", 0],
      ["Three", 1],
      ["Four", 1],
      ["One", 2],
    ],
  );
  assert.match(rows[2].state, /not downloaded/);
  await assert.rejects(
    W.lookup(["1"], async () => ({ ok: false, status: 503 })),
    /503/,
  );
});
