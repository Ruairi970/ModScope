// Each job loads only the modules its case needs (small jobs start faster).
const { parentPort, workerData } = require("worker_threads"),
  d = () => require("./core/diagnostics");
async function run({ op, g, path, db, s, deep, ironyPath }) {
  let progress = (x) => parentPort.postMessage({ progress: x });
  // Log analysis and Tick Lab read the scan's owner/index lookups, which stay in
  // index.db (core/store.js).
  if (["diagnose", "ticklab"].includes(op))
    require("./core/store").attach(s, db, g?.dir);
  switch (op) {
    case "backup":
      return require("./core/backup").backup(s.mods, path, progress);
    case "restore":
      return require("./core/backup").restore(path[0], path[1], progress);
    case "discover": {
      const r = require("./core/discovery").discover(path),
        { specs } = require("./core/adapters");
      for (const x of r.games) x.supported = x.id in specs;
      return r;
    }
    case "scan":
      return {
        __json: require("./core/store").ship(
          await require("./core/scan").scan(g, db, deep, progress),
          db,
          g.dir,
        ),
      };
    case "logs":
      return d().logs(path);
    case "diagnose":
      return d().diagnose(path, s, progress);
    case "save":
      return d().saveInfo(path, s, g);
    case "envreport":
      return require("./core/envreport").build(g, { ironyPath });
    case "rules":
      return require("./core/graph").validate(JSON.parse(path));
    // Community rules sources (core/community.js). `path` carries the request.
    // Whole mod list check with the user's ck3-tiger (core/patch/tiger.js).
    case "tiger-playset":
      return require("./core/patch/tiger").playset({
        exe: path.exe,
        game: g?.dir,
        mods: path.mods,
      });
    // Optional Steam Workshop check (core/workshop.js); runs only on request.
    case "workshop": {
      const w = require("./core/workshop"),
        mods = path.mods || [],
        info = await w.lookup(mods.map((m) => m.workshop).filter(Boolean));
      return {
        checked: Object.keys(info).length,
        rows: w.review(mods, info, g?.id),
      };
    }
    case "community-list":
      return {
        sources: require("./core/community").list(
          require("path").dirname(db),
          g.id,
        ),
        suggested: require("./core/community").suggested(g.id),
      };
    case "community-add":
      return require("./core/community").add(
        require("path").dirname(db),
        g.id,
        path,
      );
    case "community-fetch":
      return require("./core/community").fetchSource(
        require("path").dirname(db),
        g.id,
        path,
      );
    case "community-remove":
      return require("./core/community").remove(
        require("path").dirname(db),
        g.id,
        path,
      );
    case "optimise":
      // Reuse the scan's stored file hashes instead of reading files again.
      require("./core/optimise/walk").useStore(db);
      return require("./core/optimise").optimise(
        s,
        workerData.session,
        workerData.options,
        progress,
      );
    // Tick Lab (core/optimise/ticklab): read-only CK3 tick cost scan.
    case "ticklab":
      return require("./core/optimise/ticklab").ticklab(
        s,
        workerData.session,
        workerData.options,
        progress,
      );
    // Patch Builder (core/patch). `path` carries the request object.
    case "patch-plan":
      return require("./core/patch").plan(s, g);
    case "patch-build":
      return require("./core/patch/job").build(s, g, path, db, progress);
    case "patch-status":
      return require("./core/patch").status(s, path);
    case "patch-remove":
      return require("./core/patch").remove(path, g);
    // Lean textures (core/textures). `path` carries the request object.
    case "textures-plan":
      return require("./core/textures").plan(s, progress);
    case "textures-build":
      return require("./core/textures").build(
        s,
        g,
        path,
        progress,
        {},
        require("path").dirname(db),
      );
    case "textures-status":
      return require("./core/textures").status(s, path, progress);
    case "textures-remove":
      return require("./core/textures").remove(path, g);
    case "textures-register":
      return require("./core/textures").register(path, s);
    case "textures-cleanup":
      return require("./core/textures").cleanup(path);
    case "textures-texconv":
      return require("./core/textures").texconv.status(
        require("path").dirname(db),
      );
    case "textures-texconv-get":
      return require("./core/textures").texconv.acquire(
        require("path").dirname(db),
      );
    case "textures-texconv-use":
      return require("./core/textures").texconv.useOwn(
        require("path").dirname(db),
        path,
      );
    // Texture settings trial (core/textures/settings). `path` carries the request.
    case "settings-read":
      return {
        ...require("./core/textures/settings").read(s),
        backups: require("./core/textures/settings").backups(
          require("path").dirname(db),
        ),
      };
    case "settings-apply":
      return require("./core/textures/settings").apply(
        s,
        require("path").dirname(db),
        path,
      );
    case "settings-restore":
      return require("./core/textures/settings").restore(
        s,
        require("path").dirname(db),
        path,
      );
    // Mod list backups and quick test switching (core/modlist). `path` carries the request.
    // Listing runs in desktop.js so it never blocks a job.
    case "modlist-backup":
      return require("./core/modlist").snapshot(
        g,
        require("path").dirname(db),
        s,
        path,
      ).id;
    case "modlist-apply":
      return require("./core/modlist").apply(
        g,
        require("path").dirname(db),
        s,
        path,
      );
    case "modlist-restore":
      return require("./core/modlist").restore(
        g,
        require("path").dirname(db),
        s,
        path,
      );
    case "modlist-delete":
      return require("./core/modlist").remove(
        g,
        require("path").dirname(db),
        path,
      );
  }
}
run(workerData)
  .then((result) => parentPort.postMessage({ result }))
  .catch((e) =>
    parentPort.postMessage({
      error: e?.message || String(e) || "Unknown error",
    }),
  );
