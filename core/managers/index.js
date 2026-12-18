// ManagerAdapter: how ModScope talks to a mod manager. Strictly read-only toward the
// manager. Output goes back as an export file the user imports, never as an edit of
// manager state. Methods may return a value or a Promise.
//
//   id, name, games            identity and the Steam app IDs it supports
//   detect(ctx)                -> { present, evidence: string[] }
//   listPlaysets(ctx)          -> { ok, source, playsets: [{ id, name, active, modCount, enabledCount }], reason? }
//   activePlayset(ctx)         -> { ok, source, playset: { id, name, mods: Entry[] }, fallback?, reason? }
//   readCollectionFile(file)   -> { ok, format, name, game, mods: Entry[], warnings: string[], reason? }
//   exportFor(ctx, ordered)    -> { ok, reason? }   (export-only, planned)
//
// ctx = { gameId, userDir, ironyPath?, amlPath? }. amlPath is the XCOM 2 Launcher folder. Entry is defined in ./common.js.
// A manager that cannot do something returns { ok: false, reason } instead of throwing.
const managers = [
  require("./paradoxLauncher"),
  require("./irony"),
  require("./xcom2Launcher"),
];
const forGame = (gameId) =>
  managers.filter((m) => m.games.includes(String(gameId)));
async function detectAll(ctx) {
  let out = [];
  for (let m of forGame(ctx.gameId))
    try {
      out.push({ id: m.id, name: m.name, ...(await m.detect(ctx)) });
    } catch (e) {
      out.push({
        id: m.id,
        name: m.name,
        present: false,
        evidence: [],
        error: e.message,
      });
    }
  return out;
}
const byId = (id) => managers.find((m) => m.id === id);
module.exports = { managers, forGame, detectAll, byId };
