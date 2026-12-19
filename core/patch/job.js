// Build, then rescan with the patch. Any failed check deletes the patch. The
// staging folder keeps its building mark until the rescan has passed, so a build
// cancelled at any point is cleaned up by the next one (build.js cleanup()).
const fs = require("fs");
const { build, finish } = require("./build");
const { rescan } = require("./verify");
const manifest = require("./manifest");

async function run(s, g, review, db, progress) {
  let r = build(s, g, review, { progress });
  if (!r.ok) return r;
  if (review.rescan === false) return finish(r);
  let more;
  try {
    more = await rescan(s, g, db, r, progress);
  } catch (e) {
    more = [{ name: "Rescan with patch", ok: false, detail: e.message }];
  }
  r.checks.push(...more);
  // A skipped rescan keeps the patch but is not counted as a pass.
  if (more.every((c) => c.ok || c.skipped)) {
    if (more.some((c) => c.skipped)) r.unverified = true;
    return finish(r);
  }
  return { ok: false, checks: discard(r) };
}
// Remove a failed patch. If that fails too (a file locked by the game), the
// failed checks are still reported, with the removal problem added.
function discard(r) {
  try {
    manifest.remove(r.dir);
    finish({ stage: r.stage });
    if (fs.existsSync(r.stage) && !fs.readdirSync(r.stage).length)
      fs.rmdirSync(r.stage);
  } catch (e) {
    r.checks.push({
      name: "Remove failed patch",
      ok: false,
      detail:
        "Could not delete " +
        r.dir +
        ": " +
        e.message +
        ". Remove it yourself.",
    });
  }
  return r.checks;
}
module.exports = { build: run, discard };
