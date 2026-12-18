// Optimise report (plan milestone M1). Read-only: it reads mod folders and logs and
// returns cards. It never writes, moves or deletes a file, and never edits launcher data.
const { inventory, hasher } = require("./walk"),
  files = require("./files"),
  logs = require("./logs"),
  { loadOrder } = require("./order");

const rank = { warning: 0, suggestion: 1, measured: 2, info: 3 };

// s: a scan result (needs mods, order, gameId). session: latest Crash Diagnostics
// result, if any. options.logs: log files to time; options.folders: log folders to
// search for them. options.history: earlier load times.
async function optimise(s, session, options = {}, progress = () => {}) {
  const start = Date.now(),
    mods = s.mods || [],
    gameId = String(s.gameId || ""),
    inv = new Map(),
    notes = [],
    budget = { files: 1000000 };
  let count = 0,
    done = 0;
  const total = mods.filter((m) => files.active(m)).length;
  for (const [i, m] of mods.entries()) {
    if (!files.active(m)) continue;
    // Name the mod and how far through the list we are: one large mod can take
    // most of the minute, so the file count alone looks stuck.
    progress({
      name: "Reading mod " + ++done + " of " + total + " · " + m.name,
      count,
      done,
      total,
      elapsed: Date.now() - start,
    });
    const x = inventory(m.path, budget);
    count += x.files.length;
    inv.set(i, x);
    if (x.partial)
      notes.push(
        m.name +
          ": folder only partly read (" +
          (x.errors[0] || "size limits") +
          ").",
      );
    // Yield so a cancel request reaches the worker between mods.
    if (i % 25 === 24) await new Promise((r) => setImmediate(r));
  }
  const idx = files.index(mods, inv),
    hash = hasher(options.hashBudget),
    ctx = { mods, inv, gameId, idx, hash };
  progress({ name: "Comparing files", count, elapsed: Date.now() - start });
  const parts = [files.shadowed(ctx), files.duplicates(ctx), files.assets(ctx)];
  progress({ name: "Reading logs", count, elapsed: Date.now() - start });
  parts.push(logs.spam(session, mods));
  let logFiles = [...(options.logs || [])];
  if (options.folders?.length)
    logFiles.push(
      ...require("../diagnostics")
        .logs(options.folders)
        .filter((x) => /\.log$/i.test(x.file))
        .slice(0, 20)
        .map((x) => x.file),
    );
  const times = logs.loadTimes(logFiles);
  const load = logs.loadCard(times, options.history, gameId);
  parts.push(load, loadOrder(s));
  const cards = parts
    .flatMap((x) => x.cards)
    .sort(
      (a, b) =>
        rank[a.tone] - rank[b.tone] ||
        (b.benefit?.bytes || 0) - (a.benefit?.bytes || 0),
    );
  cards.forEach((c, n) => (c.n = n));
  return {
    time: Date.now(),
    elapsed: Date.now() - start,
    gameId,
    scanTime: s.time,
    session: session?.time || null,
    files: count,
    bytes: parts[2].total || 0,
    cards,
    loadTimes: load.history || [],
    notes: [...notes, ...parts.flatMap((x) => x.notes)],
  };
}

module.exports = { optimise };
