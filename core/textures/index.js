// Lean textures entry points used by worker.js. See docs/Lean-Textures.md.
const planner = require("./plan");
const builder = require("./build");
const { status } = require("./status");
const manifest = require("./manifest");
const encode = require("./encode");

const plan = (s, progress) => planner.plan(s, { progress });
// req: { parent, settings, orderHash, rebuild, register }
// `data` is the app's data folder, where texconv is kept (Phase 3).
async function build(s, g, req, progress, options = {}, data) {
  let c = req.settings?.categories || {};
  if (data && options.texconv === undefined && (c.compress || c.mips)) {
    let st = encode.status(data);
    if (!st.supported)
      throw Error(
        "Compression and added mips need Windows. Turn those options off to build.",
      );
    if (!st.ready)
      throw Error(
        st.texconv?.problem ||
          "Set up texconv first, or turn compression and added mips off.",
      );
    options = { ...options, texconv: { path: st.texconv.path } };
  }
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
  remove: (dir, g) => manifest.remove(dir, { g }),
  register: (dir, s) => builder.register(dir, s),
  cleanup: (parent) => builder.cleanup(parent),
  texconv: {
    status: (data) => encode.status(data),
    acquire: (data) => encode.acquire(data),
    useOwn: (data, file) => encode.useOwn(data, file),
  },
};
