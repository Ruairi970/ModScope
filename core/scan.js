const fs = require("fs"),
  crypto = require("crypto"),
  p = require("path"),
  { DatabaseSync } = require("node:sqlite");
const { lower, j, read } = require("./discovery"),
  { adapter, inventory } = require("./adapters"),
  { definitions } = require("./formats"),
  { graph } = require("./graph");
const hash = (x) => crypto.createHash("sha256").update(x).digest("hex");
function* files(d, errors, depth = 0) {
  if (depth > 80) {
    errors.push("Depth limit " + d);
    return;
  }
  try {
    let s = fs.lstatSync(d);
    if (s.isSymbolicLink()) {
      errors.push("Skipped link " + d);
      return;
    }
    if (s.isFile()) yield [d, s];
    else if (s.isDirectory())
      for (let f of fs.readdirSync(d).sort())
        yield* files(j(d, f), errors, depth + 1);
  } catch (e) {
    errors.push(e.message);
  }
}
function fingerprint(f, buffer) {
  let h = crypto.createHash("sha256"),
    b = buffer || Buffer.allocUnsafe(262144),
    fd = fs.openSync(f, "r");
  try {
    for (let n; (n = fs.readSync(fd, b));) h.update(b.subarray(0, n));
    return h.digest("hex");
  } finally {
    fs.closeSync(fd);
  }
}
const { collector } = require("./evidence"),
  { engineFor, fileAnalysis, genericAnalysis } = require("./layers");
async function scan(game, dbfile, deep = false, progress = () => {}) {
  const start = Date.now(),
    errors = [],
    a = adapter(game),
    engine = engineFor(game.id);
  const g = {
    ...game,
    version: game.version || a.version,
    builtins: engine.rules,
  };
  if (game.lib && /^\d+$/.test(game.id)) {
    try {
      const manifest = j(game.lib, "appmanifest_" + game.id + ".acf");
      if (fs.existsSync(manifest)) {
        const app = require("./discovery").kv(read(manifest)).appstate;
        if (app.appid === game.id && typeof app.buildid === "string")
          g.build = app.buildid;
      }
    } catch (e) {
      errors.push("Build unavailable • " + e.message);
    }
  }
  const mods = inventory(g, a, errors),
    { issue, summarize } = collector(g, mods);
  let cached = 0,
    count = 0,
    ownerCount = 0,
    recordCount = 0,
    limited = false;
  const db = new DatabaseSync(dbfile);
  db.exec(
    "PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS hashes(path TEXT PRIMARY KEY,stamp TEXT,h TEXT); CREATE TEMP TABLE providers(path TEXT,i INTEGER,h TEXT,file TEXT); BEGIN",
  );
  const get = db.prepare("select h from hashes where path=? and stamp=?"),
    save = db.prepare("insert or replace into hashes values(?,?,?)"),
    put = db.prepare("insert into providers values(?,?,?,?)");
  const broad = new Set(),
    defs = new Map(),
    refs = [],
    index = Object.create(null),
    owners = Object.create(null);
  const max = Math.max(16, Math.min(Number(g.limit) || 1024, 4096)) * 1024;
  function owner(key, i, file, role, line) {
    key = lower(key);
    if (key.length < 2 || key.length > 280 || broad.has(key)) return;
    if (ownerCount >= 180000) {
      limited = true;
      return;
    }
    let rows = (owners[key] ??= []);
    if (rows.length >= 256) {
      // Avoid blaming the first 256 providers of a non-discriminating log term.
      broad.add(key);
      ownerCount -= rows.length;
      delete index[key];
      delete owners[key];
      return;
    }
    rows.push({ i, role, file, line });
    ownerCount++;
    let ids = (index[key] ??= []);
    if (!ids.includes(i)) ids.push(i);
  }
  function inactiveVersionFolder(path, g, m) {
    if (g.id !== "294100" || !/^\d+\.\d+\//.test(path)) return false;
    const v = String(g.version || "").match(/^\d+\.\d+/)?.[0];
    if (!v) m.partial = true;
    return !v || path.split("/")[0] !== m.selectedFolder;
  }
  function record(i, path, h, f, buf, archive = false) {
    if (
      /^(descriptor\.mod|about\/about.xml|mod.info|submodule.xml|.*\.xcommod)$/.test(
        path,
      )
    )
      return;
    put.run(path, i, h, f);
    owner(path, i, path, archive ? "archive" : "file");
    if (path.includes("/"))
      owner(p.posix.basename(path), i, path, archive ? "archive" : "file");
    if (!buf) return;
    if (buf.includes(0) || buf.length > max) {
      mods[i].partial = true;
      if (errors.length < 500)
        errors.push("Unsupported encoding or size: " + f);
      return;
    }
    let text = buf.toString("utf8").replace(/^\uFEFF/, "");
    let scoped = engine.definitions && engine.matches?.test(path) && !archive;
    const records = scoped
      ? engine.definitions(path, text)
      : definitions(path, text, archive ? "0" : g.id);
    for (let x of records) {
      if (++recordCount > 250000) {
        limited = true;
        mods[i].partial = true;
        break;
      }
      let key = x.key.split("/").pop(),
        role = x.kind === "reference" ? "reference" : "definition";
      if (x.kind !== "syntax")
        owner(key, i, path, archive ? "archive" : role, x.line);
      let row = { ...x, i, file: path, engine: !!scoped, archive };
      if (x.kind === "reference") {
        refs.push(row);
        continue;
      }
      let group = defs.get(x.key);
      if (!group) defs.set(x.key, (group = []));
      group.push(row);
    }
  }
  try {
    let shared = Buffer.allocUnsafe(262144);
    const textFile =
      /\.(ini|json|ya?ml|xml|csv|vdf|txt|gui|set|def|inc|ext|mi)$/;
    for (let [i, m] of mods.entries()) {
      if (m.missing) continue;
      let digest = crypto.createHash("sha256"),
        prior = errors.length,
        empty = [],
        bad = [],
        sample = Object.create(null);
      for (let [f, s] of files(m.path, errors)) {
        let path = lower(m.plugin ? m.name : p.relative(m.path, f)),
          stamp = [s.size, s.mtimeMs, s.ctimeMs, s.ino].join("|");
        m.count++;
        count++;
        m.size += s.size;
        m.modified = Math.max(m.modified, s.mtimeMs);
        if (count % 100 === 1)
          progress({ count, name: m.name, elapsed: Date.now() - start });
        try {
          let text = textFile.test(path),
            buf = text && s.size <= max ? fs.readFileSync(f) : null;
          if (text && !buf) {
            m.partial = true;
            if (errors.length < 500) errors.push("Semantic size limit " + f);
          }
          let h = !deep && get.get(f, stamp)?.h;
          if (h) {
            cached++;
            if (buf) {
              let verified = hash(buf);
              if (verified !== h) {
                h = verified;
                cached--;
                save.run(f, stamp, h);
              }
            }
          } else {
            h = buf ? hash(buf) : fingerprint(f, shared);
            save.run(f, stamp, h);
          }
          digest.update(JSON.stringify([path, h]));
          if (m.count <= 150) sample[path] = h;
          if (!s.size && text) empty.push(path);
          if (bad.length < 20 && !s.size && /\.(dll|exe|so|dylib)$/i.test(path))
            bad.push({ i, file: path, reason: "Empty binary module" });
          if (inactiveVersionFolder(path, g, mods[i])) continue;
          record(i, path, h, f, buf);
          if (/\.(zip|pak)$/.test(path))
            await require("./archive")(f, (name, b) =>
              record(
                i,
                lower(name),
                hash(b),
                f + "!" + name,
                textFile.test(name.toLowerCase()) ? b : null,
                true,
              ),
            );
        } catch (e) {
          m.partial = true;
          if (errors.length < 500) errors.push(f + " " + e.message);
          if (bad.length < 20)
            bad.push({ i, file: path, reason: e.message.slice(0, 250) });
        }
      }
      m.digest = digest.digest("hex");
      m.sample = sample;
      if (!m.count && m.status !== "Untracked") m.status = "Empty";
      if (errors.length > prior) m.partial = true;
      if (bad.length)
        issue(
          "Parse",
          "Low",
          "Invalid or unreadable file • " + bad[0].reason.slice(0, 95),
          [i],
          "Check file access, encoding and syntax. Verify the download before testing.",
          bad[0].file,
          "Confirmed",
          bad,
        );
      if (empty.length)
        issue(
          "Coverage",
          "Informational",
          "Empty text files",
          [i],
          "Check whether these are intentional placeholders.",
          empty[0],
          "Confirmed",
          empty.slice(0, 20).map((file) => ({ i, file })),
        );
    }
    progress({
      count,
      name: "Resolving requirements and definitions",
      elapsed: Date.now() - start,
    });
    let ctx = { g, mods, a, defs, refs, issue, errors, files, progress, db };
    engine.dependencies?.(ctx);
    let order = graph(g, mods, issue);
    db.exec("COMMIT; CREATE INDEX paths ON providers(path)");
    fileAnalysis({ ...ctx, order });
    genericAnalysis(ctx);
    engine.analyze?.(ctx);
    if (limited)
      errors.unshift(
        "Index limits reached. Some ownership and semantic checks are incomplete.",
      );
    let configs = [];
    for (let file of a.configs.filter(fs.existsSync))
      try {
        configs.push({ file, digest: hash(read(file)) });
      } catch (e) {
        errors.push(e.message);
      }
    let report = summarize();
    return {
      ...report,
      game: g.name,
      gameId: g.id,
      dir: g.dir,
      build: g.build,
      version: g.version,
      mods,
      order,
      index,
      owners,
      errors: errors.slice(0, 500),
      count,
      cached,
      configs,
      elapsed: Date.now() - start,
      time: Date.now(),
      coverage: a.coverage,
      capabilities: {
        Attribution:
          broad.size +
          " common terms with over 256 records withheld from log matches",
        Activation: g.order
          ? "Manual checklist"
          : a.configs.length
            ? "Local activation hints. Confirm in launcher."
            : "Unknown until confirmed",
        "File priority":
          g.id === "1158310"
            ? "Last known enabled loose provider only"
            : "Unknown. No general winner inferred.",
        Runtime: "Guided tests only",
        ...a.capabilities,
      },
      logs: a.logs,
      vanilla: a.vanilla,
      userDir: a.userDir,
    };
  } finally {
    db.close();
  }
}
module.exports = { scan, files, hash, fingerprint };
