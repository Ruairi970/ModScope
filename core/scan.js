const fs = require("fs"),
  crypto = require("crypto"),
  p = require("path"),
  { DatabaseSync } = require("node:sqlite");
const { lower, j, read } = require("./discovery"),
  { adapter, inventory } = require("./adapters"),
  { definitions } = require("./formats"),
  { graph } = require("./graph");
const hash = require("./sha256");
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
const { collector } = require("./evidence"),
  { engineFor, fileAnalysis, genericAnalysis } = require("./layers"),
  work = require("./scanwork"),
  { fingerprint } = work,
  { estimator, units } = require("./estimate");
async function scan(game, dbfile, deep = false, progress = () => {}) {
  const start = Date.now(),
    errors = [],
    a = adapter(game),
    engine = engineFor(game.id);
  const g = {
    ...game,
    ...(a.wotc != null && { wotc: a.wotc }),
    version: game.version || a.version,
    builtins: engine.rules || require("./community").builtin(game.id),
    // Community sources the user added in Settings (core/community.js).
    community: require("./community").load(
      dbfile ? p.dirname(dbfile) : "",
      game.id,
    ),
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
    "PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS hashes(path TEXT PRIMARY KEY,stamp TEXT,h TEXT); CREATE TABLE IF NOT EXISTS timings(game TEXT PRIMARY KEY,data TEXT); CREATE TEMP TABLE providers(path TEXT,i INTEGER,h TEXT,file TEXT); CREATE TEMP TABLE seen(path TEXT PRIMARY KEY); BEGIN",
  );
  // Every file listed this scan. Cached hashes under a scanned mod folder that
  // were not seen belong to removed or updated files and are dropped at the end.
  const saw = db.prepare("insert or ignore into seen values(?)");
  const get = db.prepare("select h from hashes where path=? and stamp=?"),
    save = db.prepare("insert or replace into hashes values(?,?,?)"),
    put = db.prepare("insert into providers values(?,?,?,?)");
  // Speeds measured on the last scan of this game, used to seed estimates.
  function priorTiming() {
    try {
      const row = db
        .prepare("select data from timings where game=?")
        .get(String(g.id));
      const t = row && JSON.parse(row.data);
      return t && t.rate > 0 ? t : null;
    } catch {
      return null;
    }
  }
  function saveTiming(t) {
    try {
      db.prepare("insert or replace into timings values(?,?)").run(
        String(g.id),
        JSON.stringify(t),
      );
    } catch {}
  }
  // Without history, assume analysis takes a tenth of the file pass. Measured
  // 3 to 15% on synthetic lists; the real figure is saved for next time.
  function analysisGuess(prior, files, rate, units) {
    if (prior?.analysisPerFile >= 0) return prior.analysisPerFile * files;
    return 0.1 * rate * units;
  }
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
  function wouldSkipVersion(path, g, m) {
    if (g.id !== "294100" || !/^\d+\.\d+\//.test(path)) return false;
    const v = String(g.version || "").match(/^\d+\.\d+/)?.[0];
    return !v || path.split("/")[0] !== m.selectedFolder;
  }
  function inactiveVersionFolder(path, g, m) {
    if (!wouldSkipVersion(path, g, m)) return false;
    if (!String(g.version || "").match(/^\d+\.\d+/)) m.partial = true;
    return true;
  }
  // pre: the read/parse result from scanwork for a text file, else null.
  function record(i, path, h, f, pre, archive = false) {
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
    if (!pre) return;
    if (pre.unsupported) {
      mods[i].partial = true;
      if (errors.length < 500)
        errors.push("Unsupported encoding or size: " + f);
      return;
    }
    if (pre.parseErr) throw Error(pre.parseErr);
    const scoped = pre.engined,
      records = pre.records;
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
      // Records are fresh objects from the parser: extend them in place (same keys,
      // same order as a spread) instead of copying each one.
      let row = Object.assign(x, { i, file: path, engine: !!scoped, archive });
      if (x.kind === "reference") {
        refs.push(row);
        continue;
      }
      let group = defs.get(x.key);
      if (!group) defs.set(x.key, (group = []));
      group.push(row);
    }
  }
  let pool = null;
  try {
    const textFile =
      /\.(ini|json|ya?ml|xml|csv|vdf|txt|gui|set|def|inc|ext|mi)$/;
    const excluded =
      /^(descriptor\.mod|about\/about.xml|mod.info|submodule.xml|.*\.xcommod)$/;
    // Pass 1: list every mod's files before reading any, so progress has a
    // real total. Listing errors keep their place relative to file errors.
    progress({ phase: "list", name: "Listing mod files", count: 0 });
    const lists = [],
      jobs = [];
    let total = 0,
      planned = 0,
      parallel = 0,
      listed = Date.now();
    for (let [i, m] of mods.entries()) {
      if (m.missing) continue;
      const list = [],
        errs = [],
        sink = { push: (e) => errs.push([list.length, e]) };
      for (let [f, st] of files(m.path, sink)) {
        saw.run(f);
        const path = lower(m.plugin ? m.name : p.relative(m.path, f)),
          stamp = [st.size, st.mtimeMs, st.ctimeMs, st.ino].join("|"),
          text = textFile.test(path),
          read = text && st.size <= max,
          known = (!deep && get.get(f, stamp)?.h) || null,
          e = {
            f,
            path,
            stamp,
            size: st.size,
            mtime: st.mtimeMs,
            text,
            read,
            known,
          };
        if (read || !known) {
          e.job = jobs.length;
          jobs.push({
            f,
            path,
            read,
            fp: !read,
            parse:
              read && !excluded.test(path) && !wouldSkipVersion(path, g, m),
          });
        }
        e.units = units(e, e.job !== undefined);
        if (e.job !== undefined) {
          jobs[e.job].units = e.units;
          // The part threads can share: everything except the per-file cost.
          parallel += e.units - units({}, false);
        }
        planned += e.units;
        list.push(e);
        if (++total % 2000 === 0)
          progress({ phase: "list", name: "Listing mod files", count: total });
      }
      lists[i] = { list, errs };
    }
    // Pass 2: read, hash and parse in chunks on worker threads, folded below
    // strictly in file order.
    const opts = { gid: g.id, max },
      size = work.threads();
    // Threads pay off only past ~150 ms of parsing and hashing; below that,
    // starting them costs more than they save.
    if (size && parallel > 150000) pool = work.pool(size, opts);
    const chunks = [];
    // About 8 ms of work per chunk: enough to hide messaging, small enough
    // to spread evenly across threads.
    for (let k = 0, cost = 0, from = 0; k <= jobs.length; k++) {
      if (k === jobs.length || cost > 8000 || k - from >= 256) {
        if (k > from) chunks.push({ from, to: k });
        from = k;
        cost = 0;
      }
      if (k < jobs.length) cost += jobs[k].units;
    }
    // Inline, each file is done as it is reached, so its records die young.
    // With threads, a few chunks per thread are kept in flight ahead.
    const ahead = pool ? pool.size * 2 : 0,
      results = new Map();
    let sent = 0;
    function result(job) {
      if (!pool) return work.work([jobs[job]], opts)[0];
      const c = chunkOf(job);
      while (sent < chunks.length && sent <= c + ahead) {
        const { from, to } = chunks[sent];
        results.set(sent, pool.run(jobs.slice(from, to)));
        sent++;
      }
      for (const k of results.keys()) if (k < c) results.delete(k);
      return results.get(c).then((rows) => rows[job - chunks[c].from]);
    }
    let lastChunk = 0;
    function chunkOf(job) {
      while (chunks[lastChunk].to <= job) lastChunk++;
      return lastChunk;
    }
    const timing = { list: Date.now() - listed },
      threads = pool ? pool.size : 0,
      known = priorTiming(),
      // A rate measured with a different thread count would mislead.
      prior = known?.threads === threads ? known : null,
      est = estimator(planned, prior?.rate, (rate) =>
        analysisGuess(known, total, rate, planned),
      );
    const filesStart = Date.now();
    let done = 0,
      last = 0;
    function tick(name, force) {
      const now = Date.now();
      if (!force && now - last < 150) return;
      last = now;
      progress({
        phase: "files",
        count,
        total,
        name,
        elapsed: now - start,
        ...est.update(done),
      });
    }
    for (let [i, m] of mods.entries()) {
      if (m.missing) continue;
      let digest = crypto.createHash("sha256"),
        prior = errors.length,
        empty = [],
        bad = [],
        sample = Object.create(null);
      const { list, errs } = lists[i];
      lists[i] = null;
      let ei = 0;
      for (let k = 0; k < list.length; k++) {
        while (ei < errs.length && errs[ei][0] <= k) errors.push(errs[ei++][1]);
        const e = list[k],
          { f, path, stamp } = e;
        m.count++;
        count++;
        m.size += e.size;
        m.modified = Math.max(m.modified, e.mtime);
        tick(m.name, count === 1);
        try {
          const r =
            e.job === undefined
              ? null
              : pool
                ? await result(e.job)
                : result(e.job);
          done += e.units;
          if (r?.readErr) throw Error(r.readErr);
          let text = e.text,
            buf = e.read ? r : null;
          if (text && !buf) {
            m.partial = true;
            if (errors.length < 500) errors.push("Semantic size limit " + f);
          }
          let h = e.known;
          if (h) {
            cached++;
            if (buf) {
              let verified = r.h;
              if (verified !== h) {
                h = verified;
                cached--;
                save.run(f, stamp, h);
              }
            }
          } else {
            if (r.hashErr) throw Error(r.hashErr);
            h = r.h;
            save.run(f, stamp, h);
          }
          digest.update(JSON.stringify([path, h]));
          if (m.count <= 150) sample[path] = h;
          if (!e.size && text) empty.push(path);
          if (bad.length < 20 && !e.size && /\.(dll|exe|so|dylib)$/i.test(path))
            bad.push({ i, file: path, reason: "Empty binary module" });
          if (inactiveVersionFolder(path, g, mods[i])) continue;
          record(i, path, h, f, buf);
          if (/\.(zip|pak)$/.test(path))
            await require("./archive")(f, (name, b) => {
              const entry = lower(name);
              record(
                i,
                entry,
                hash(b),
                f + "!" + name,
                textFile.test(name.toLowerCase())
                  ? work.parse(g.id, max, entry, b, true, !excluded.test(entry))
                  : null,
                true,
              );
            });
        } catch (e) {
          m.partial = true;
          if (errors.length < 500) errors.push(f + " " + e.message);
          if (bad.length < 20)
            bad.push({ i, file: path, reason: e.message.slice(0, 250) });
        }
      }
      while (ei < errs.length) errors.push(errs[ei++][1]);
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
    pool?.close();
    pool = null;
    timing.files = Date.now() - filesStart;
    // Analysis has no natural counter; its estimate comes from the previous
    // scan on this machine, scaled by size, and counts down from there.
    const analysisStart = Date.now(),
      expected = analysisGuess(
        known,
        total,
        timing.files / Math.max(1, done),
        planned,
      );
    const step = (x) =>
      progress({
        phase: "analysis",
        count,
        total,
        elapsed: Date.now() - start,
        percent: 100,
        ...x,
        eta: Math.max(0, expected - (Date.now() - analysisStart)),
      });
    step({ name: "Resolving requirements and definitions" });
    let ctx = {
      g,
      mods,
      a,
      defs,
      refs,
      issue,
      errors,
      files,
      progress: step,
      db,
    };
    engine.dependencies?.(ctx);
    let order = graph(g, mods, issue);
    // A key range on the primary key, [root, root with its last separator
    // bumped by one), is exactly the paths under root and uses the index.
    const prune = db.prepare(
      "delete from hashes where path>=? and path<? and path not in (select path from seen)",
    );
    for (const m of mods)
      if (!m.missing && m.path && !m.plugin) {
        const root = j(m.path, "/"),
          end =
            root.slice(0, -1) +
            String.fromCharCode(root.charCodeAt(root.length - 1) + 1);
        prune.run(root, end);
      }
    db.exec("COMMIT; CREATE INDEX paths ON providers(path)");
    step({ name: "Comparing files between mods" });
    fileAnalysis({ ...ctx, order });
    step({ name: "Comparing definitions" });
    genericAnalysis(ctx);
    step({ name: "Checking game rules" });
    engine.analyze?.(ctx);
    timing.analysis = Date.now() - analysisStart;
    saveTiming({
      rate: timing.files / Math.max(1, done),
      analysisPerFile: timing.analysis / Math.max(1, total),
      files: total,
      threads,
    });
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
      timing,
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
      ...(a.wotc != null && { wotc: a.wotc }),
    };
  } finally {
    pool?.close();
    db.close();
  }
}
module.exports = { scan, files, hash, fingerprint };
