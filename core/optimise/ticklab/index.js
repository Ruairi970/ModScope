// Tick Lab (CK3, Optimise milestone M1). Read-only: a static cost scan of the
// enabled mods' script, optional attribution of named profile rows, settings
// cards and benchmark maths. It never edits a mod, the game, the launcher or a
// save, and never types into the game.
const { patterns } = require("./patterns"),
  { attribute, rank } = require("./attribute"),
  { readSettings, cards } = require("./settings");

const CK3 = "1158310";

// s: { mods, gameId, time, userDir }. session: latest Crash Diagnostics result.
// options.profile: optional named rows [{ name, ms, hits, kind }].
function ticklab(s, session, options = {}, progress = () => {}) {
  const start = Date.now();
  if (String(s.gameId) !== CK3)
    throw Error("Tick Lab is for Crusader Kings III only.");
  const mods = s.mods || [];
  progress({ name: "Reading script folders", count: 0 });
  const scan = patterns(mods, session);
  progress({ name: "Ranking findings", count: scan.files });
  const attributed = options.profile?.length
    ? attribute(options.profile, scan.index, mods)
    : null;
  const hits = rank(scan.hits, attributed);
  const settings = readSettings(s.userDir?.path || s.userDir || null);
  const counts = {};
  for (const h of hits) counts[h.rule] = (counts[h.rule] || 0) + 1;
  return {
    time: Date.now(),
    elapsed: Date.now() - start,
    gameId: CK3,
    scanTime: s.time || null,
    session: session?.time || null,
    files: scan.files,
    objects: scan.objects,
    counts,
    hits: hits.slice(0, 2000),
    truncated: Math.max(0, hits.length - 2000),
    perMod: scan.perMod,
    pulses: scan.pulses,
    rules: scan.rules,
    attribution: attributed,
    settings: { file: settings.file, found: settings.found },
    cards: cards(settings, scan.rules),
    notes: [
      ...(attributed
        ? []
        : [
            "No profile yet: every static finding is For information. A finding becomes Fix first only when a measured profile ranks its script in the top 50.",
          ]),
      ...scan.notes.slice(0, 50),
      ...(scan.notes.length > 50
        ? [scan.notes.length - 50 + " more files not read."]
        : []),
    ],
  };
}

module.exports = { ticklab, CK3 };
