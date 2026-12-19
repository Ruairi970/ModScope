// Lean textures entry points used by worker.js. See docs/Lean-Textures.md.
const planner = require("./plan");
const builder = require("./build");
const { status } = require("./status");
const manifest = require("./manifest");

const plan = (s, progress) => planner.plan(s, { progress });
// req: { parent, settings, orderHash, rebuild, register }
async function build(s, g, req, progress, options = {}) {
  let r = await builder.build(s, g, req, { progress, ...options });
  // The build stands on its own; a launcher file that can't be written is reported.
  if (req.register)
    try {
      r.launcher = builder.register(r.dir, s).file;
    } catch (e) {
      r.launcherError = e.message;
    }
  return r;
}
module.exports = {
  plan,
  build,
  status,
  remove: (dir) => manifest.remove(dir),
  register: (dir, s) => builder.register(dir, s),
  cleanup: (parent) => builder.cleanup(parent),
};
