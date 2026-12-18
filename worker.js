const { parentPort, workerData } = require("worker_threads"),
  d = require("./core/diagnostics"),
  { scan } = require("./core/scan"),
  { discover } = require("./core/discovery");
async function run({ op, g, path, db, s, deep, ironyPath }) {
  let progress = (x) => parentPort.postMessage({ progress: x });
  switch (op) {
    case "backup":
      return require("./core/backup").backup(s.mods, path, progress);
    case "restore":
      return require("./core/backup").restore(path[0], path[1], progress);
    case "discover": {
      const r = discover(path),
        { specs } = require("./core/adapters");
      for (const x of r.games) x.supported = x.id in specs;
      return r;
    }
    case "scan":
      return scan(g, db, deep, progress);
    case "logs":
      return d.logs(path);
    case "diagnose":
      return d.diagnose(path, s, progress);
    case "save":
      return d.saveInfo(path, s, g);
    case "envreport":
      return require("./core/envreport").build(g, { ironyPath });
    case "rules":
      return require("./core/graph").validate(JSON.parse(path));
    case "optimise":
      return require("./core/optimise").optimise(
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
      return require("./core/patch").remove(path);
  }
}
run(workerData)
  .then((result) => parentPort.postMessage({ result }))
  .catch((e) => parentPort.postMessage({ error: e.message }));
