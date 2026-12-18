// Build, then rescan with the patch. Any failed check deletes the patch.
const { build } = require("./build");
const { rescan } = require("./verify");
const manifest = require("./manifest");

async function run(s, g, review, db, progress) {
  let r = build(s, g, review, { progress });
  if (!r.ok || review.rescan === false) return r;
  let more;
  try {
    more = await rescan(s, g, db, r, progress);
  } catch (e) {
    more = [{ name: "Rescan with patch", ok: false, detail: e.message }];
  }
  r.checks.push(...more);
  if (more.every((c) => c.ok)) return r;
  manifest.remove(r.dir);
  return { ok: false, checks: r.checks };
}
module.exports = { build: run };
