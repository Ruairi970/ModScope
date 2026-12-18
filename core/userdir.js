const fs = require("fs"),
  p = require("path"),
  os = require("os");
const isDir = (f) => {
  try {
    return fs.statSync(f).isDirectory();
  } catch {
    return false;
  }
};
// Finds a game's user-data folder (e.g. "Paradox Interactive/Crusader Kings III").
// Documents is often redirected (OneDrive Known Folder Move), so os.homedir() +
// "Documents" is only the last resort. `g.docs` is the real Documents path that the
// desktop shell resolves from Windows (Electron app.getPath("documents")).
// Pure and read-only: `home` and `env` are injectable for tests.
function resolveUserDir(
  g,
  sub,
  { home = os.homedir(), env = process.env } = {},
) {
  let candidates = [];
  const add = (path, source) => {
    if (path && !candidates.some((c) => c.path === path))
      candidates.push({ path, source });
  };
  if (g.user) add(g.user, "Chosen by you");
  if (sub) {
    if (g.docs) add(p.join(g.docs, sub), "Windows Documents folder");
    for (let k of ["OneDriveConsumer", "OneDriveCommercial", "OneDrive"])
      if (env[k]) add(p.join(env[k], "Documents", sub), "OneDrive Documents");
    add(p.join(home, "OneDrive", "Documents", sub), "OneDrive Documents");
    add(p.join(home, "Documents", sub), "Default Documents folder");
  }
  for (let c of candidates) c.exists = isDir(c.path);
  if (!candidates.length)
    return { dir: "", found: false, source: "", candidates };
  let hit =
    (g.user && candidates[0]) ||
    candidates.find((c) => c.exists) ||
    candidates.find((c) => c.source === "Windows Documents folder") ||
    candidates.find((c) => c.source === "Default Documents folder");
  return { dir: hit.path, found: hit.exists, source: hit.source, candidates };
}
module.exports = { resolveUserDir };
