const fs = require("fs"),
  p = require("path"),
  os = require("os"),
  z = require("zlib");
const { scan } = require("../core/scan"),
  D = require("../core/diagnostics"),
  { read } = require("../core/discovery");
function clean(x) {
  let text = String(x);
  if (
    /password|passwd|credential|bearer\s|token\b|secret|authorization|cookie|api[_ -]?key|sessionid|private key|https?:\/\//i.test(
      text,
    )
  )
    return "[sensitive text removed]";
  let user = os.userInfo().username;
  if (user.length > 1)
    text = text.replace(
      new RegExp(
        "\\b" + user.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b",
        "gi",
      ),
      "[user]",
    );
  return text
    .replace(
      /(?:[a-z]:[\\/]|\\\\|\/(?:home|users|mnt|media|tmp|workspace|var|root)\/).*$/gim,
      "[path]",
    )
    .replace(/[\w.+-]+@[\w.-]+/g, "[email]")
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, "[address]")
    .replace(/\b\d{16,}\b/g, "[account]")
    .slice(0, 600);
}
function zip(text) {
  const raw = Buffer.from(text),
    data = z.deflateRawSync(raw),
    name = Buffer.from("diagnostics.json");
  const h = Buffer.alloc(30),
    c = Buffer.alloc(46),
    end = Buffer.alloc(22);
  h.writeUInt32LE(0x04034b50);
  h.writeUInt16LE(20, 4);
  h.writeUInt16LE(8, 8);
  h.writeUInt16LE(33, 12);
  h.writeUInt32LE(z.crc32(raw), 14);
  h.writeUInt32LE(data.length, 18);
  h.writeUInt32LE(raw.length, 22);
  h.writeUInt16LE(name.length, 26);
  c.writeUInt32LE(0x02014b50);
  c.writeUInt16LE(20, 4);
  h.copy(c, 6, 4, 30);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(c.length + name.length, 12);
  end.writeUInt32LE(h.length + name.length + data.length, 16);
  return Buffer.concat([h, name, data, c, name, end]);
}
async function collect(
  { game, options: o, log, activity, report, ironyFile, roaming },
  progress = () => {},
) {
  const iron =
    game.id === "1158310" && o.irony && roaming
      ? require("./irony").inspect(game, roaming, ironyFile, o.useIrony)
      : null;
  if (iron?.order) game = { ...game, order: iron.order };
  const s = await scan(game, ":memory:", true, progress);
  let out = {
    format: "ModScope Collector 1.1",
    irony: iron?.info,
    game: game.name,
    appId: game.id,
    build: s.build,
    version: s.version || "Unknown",
    edition: game.id === "268500" ? (game.wotc ? "WOTC" : "Base") : undefined,
    scenario: o.scenario,
    notes: o.notes,
    coverage: s.coverage,
    activation: iron?.order ? iron.info.source : s.capabilities.Activation,
    files: s.count,
    scanMs: s.elapsed,
    libraryCount: game.libraries?.length,
    warnings: s.errors,
    omitted: s.omitted,
  };
  if (o.inventory)
    out.mods = s.mods.map((m, index) => ({
      index,
      name: m.name,
      id: m.id,
      workshop: m.workshop,
      version: m.version,
      supported: m.supported,
      enabled: m.enabled,
      order: m.pos,
      source: iron?.order ? iron.info.source : m.activationSource,
      missing: m.missing,
      status: m.status,
      requires: m.requires,
      needs: m.needs,
      incompatible: m.incompatible,
      before: m.before,
      after: m.after,
      replace: m.replace,
      files: m.count,
      bytes: m.size,
      modified: m.modified,
      workshopUpdate: m.updated,
      sha256: o.hashes ? m.digest : undefined,
      sample: o.hashes
        ? Object.entries(m.sample || {}).slice(0, 15)
        : undefined,
    }));
  if (o.analysis) {
    out.findingCount = s.findings.length;
    out.findings = s.findings.slice(0, 2500).map((f) => ({
      id: f.id,
      category: f.category,
      title: f.title,
      severity: f.severity,
      strength: f.strength,
      mods: f.ids.slice(0, 100),
      file: f.file,
      action: f.action,
      providers:
        o.hashes && f.category === "Files"
          ? f.details.slice(0, 30).map((x) => [x.i, x.h, x.effect])
          : undefined,
    }));
    out.orderPreview = s.order.preview;
  }
  if (o.logs) {
    const paths = log
      ? [log]
      : D.logs(s.logs)
          .filter((x) =>
            /\.(log|rpt|err|crash)$|exception\.txt|error\.txt/i.test(x.file),
          )
          .slice(0, 6)
          .map((x) => x.file);
    if (paths.length)
      try {
        let d = await D.diagnose(paths, s, progress);
        out.logs = {
          sources: d.items
            .slice(0, 40)
            .map((x) => [p.basename(x.file), x.time, x.size]),
          errors: d.errors,
          lines: d.lines,
          truncated: d.truncated || d.groups.length > 500,
          groups: d.groups.slice(0, 500).map((x) => ({
            category: x.category,
            severity: x.severity,
            count: x.count,
            first: x.first.line,
            last: x.last.line,
            file: p.basename(x.first.file),
            message: o.messages ? x.key : undefined,
            matches: x.matches
              .slice(0, 15)
              .map((y) => [y.i, y.role, y.strength]),
          })),
        };
      } catch (e) {
        out.logs = { error: e.message };
      }
    else
      out.logs =
        "No supported logs found. Select a log or the game user folder.";
  }
  if (o.activity) {
    try {
      out.activity = read(activity, 8388608)
        .split("\n")
        .filter(Boolean)
        .slice(-60)
        .flatMap((line) => {
          try {
            let { time, op, error } = JSON.parse(line);
            return [{ time, op, error }];
          } catch {
            return [];
          }
        });
    } catch {
      out.activity = "Unavailable or over 8 MiB";
    }
  }
  if (report) {
    const r = JSON.parse(read(report, 16777216));
    if (
      !Array.isArray(r.findings) ||
      !Array.isArray(r.mods) ||
      r.game !== game.name
    )
      throw Error("Choose a ModScope JSON report with the same game name.");
    out.previous = {
      game: r.game,
      build: r.build,
      version: r.version,
      findings: r.findings
        .slice(0, 500)
        .map((row) =>
          Array.isArray(row)
            ? row.filter((x) => typeof x === "string").slice(0, 5)
            : [],
        ),
      modCount: r.mods.length,
    };
  }
  const text = JSON.stringify(
    out,
    (_, v) => (typeof v === "string" ? clean(v) : v),
    2,
  );
  if (Buffer.byteLength(text) > 24 * 1024 * 1024)
    throw Error(
      "Preview exceeds 24 MiB. Deselect fingerprints or findings and retry.",
    );
  return text;
}
module.exports = { collect, zip, clean };
