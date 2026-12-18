// Per-file scan work that does not depend on scan order: read, hash and parse.
// scan.js runs it on a small pool of worker threads for large mod lists and
// inline for small ones, then folds the results in file order on the main
// thread, so findings are the same either way.
const fs = require("node:fs"),
  os = require("node:os"),
  { Worker, parentPort, workerData } = require("node:worker_threads"),
  sha256 = require("./sha256"),
  { definitions } = require("./formats"),
  { engineFor } = require("./layers");

const engines = new Map();
function engine(gid) {
  if (!engines.has(gid)) engines.set(gid, engineFor(gid));
  return engines.get(gid);
}
// The path's engine applies only to loose files, never archive entries.
function scoped(gid, path, archive) {
  const e = engine(gid);
  return !!(e.definitions && e.matches?.test(path) && !archive);
}
// Same order of checks as the original single-threaded record(): binary or
// oversized text is reported, not parsed; a parse failure is kept as a message
// so the caller can raise it at the same point it used to.
function parse(gid, max, path, buf, archive = false, wanted = true) {
  if (!wanted) return {};
  if (buf.includes(0) || buf.length > max) return { unsupported: true };
  const engined = scoped(gid, path, archive);
  try {
    const text = buf.toString("utf8").replace(/^\uFEFF/, "");
    return {
      engined,
      records: engined
        ? engine(gid).definitions(path, text)
        : definitions(path, text, archive ? "0" : gid),
    };
  } catch (e) {
    return { engined, parseErr: e.message };
  }
}
function fingerprint(f, buffer) {
  let h = require("node:crypto").createHash("sha256"),
    b = buffer || Buffer.allocUnsafe(262144),
    fd = fs.openSync(f, "r");
  try {
    for (let n; (n = fs.readSync(fd, b));) h.update(b.subarray(0, n));
    return h.digest("hex");
  } finally {
    fs.closeSync(fd);
  }
}
// task: { f, read, fp, path, parse }. read: text small enough to read and
// hash; fp: binary that needs a streamed fingerprint; parse: wanted records.
const shared = Buffer.allocUnsafe(262144);
function work(tasks, { gid, max }) {
  return tasks.map((t) => {
    if (t.read) {
      let buf;
      try {
        buf = fs.readFileSync(t.f);
      } catch (e) {
        return { readErr: e.message };
      }
      return {
        h: sha256(buf),
        ...parse(gid, max, t.path, buf, false, t.parse),
      };
    }
    try {
      return { h: fingerprint(t.f, shared) };
    } catch (e) {
      return { hashErr: e.message };
    }
  });
}
// A fixed set of threads, fed one chunk at a time. Falls back to inline work
// for any chunk a thread fails on, so a crashed thread never loses results.
function pool(size, options) {
  const idle = [],
    queue = [],
    all = [];
  let closed = false;
  function spawn() {
    const w = new Worker(__filename, {
      workerData: { scanwork: true, ...options },
    });
    w.unref();
    all.push(w);
    idle.push(w);
  }
  for (let i = 0; i < size; i++) spawn();
  function pump() {
    while (idle.length && queue.length) {
      const w = idle.pop(),
        { tasks, resolve } = queue.shift();
      const done = (result) => {
        w.off("message", ok).off("error", fail);
        if (!closed) idle.push(w);
        resolve(result);
        pump();
      };
      const ok = (result) => done(result),
        fail = () => {
          w.off("message", ok);
          all.splice(all.indexOf(w), 1);
          resolve(work(tasks, options));
          if (!closed && all.length < size) spawn();
          pump();
        };
      w.once("message", ok).once("error", fail);
      w.postMessage(tasks);
    }
  }
  return {
    size,
    run: (tasks) =>
      new Promise((resolve) => {
        queue.push({ tasks, resolve });
        pump();
      }),
    close() {
      closed = true;
      for (const w of all) w.terminate();
    },
  };
}
// Leave one core for the UI and SQLite. More than six rarely helps: the main
// thread's in-order fold becomes the limit.
function threads() {
  const forced = process.env.MODSCOPE_SCAN_THREADS;
  if (forced !== undefined && forced !== "")
    return Math.max(0, Number(forced) | 0);
  const n = os.availableParallelism?.() ?? os.cpus().length;
  return Math.max(0, Math.min(6, n - 1));
}
if (workerData?.scanwork && parentPort)
  parentPort.on("message", (tasks) =>
    parentPort.postMessage(work(tasks, workerData)),
  );
module.exports = { work, parse, pool, threads, scoped, fingerprint };
