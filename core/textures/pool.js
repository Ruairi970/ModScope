// A small worker-thread pool for texture jobs. With size 0 jobs run inline
// (tests and single-core machines). Terminating the parent worker ends these too.
const os = require("os"),
  p = require("path"),
  { Worker } = require("worker_threads");

function pool(
  size = Math.max(1, Math.min(8, os.cpus().length - 1)),
  options = {},
) {
  if (size <= 0) {
    const ops = require("./ops"),
      encode = options.texconv && require("./encode").encoder(options.texconv);
    return {
      run: (t) => ops.run(t, { encode }),
      close: async () => {},
      size: 0,
    };
  }
  let workers = [],
    queue = [],
    waiting = new Map(),
    next = 0;
  for (let i = 0; i < size; i++) {
    let w = new Worker(p.join(__dirname, "task.js"), { workerData: options });
    w.idle = true;
    w.on("message", ({ id, result, error, child, live }) => {
      // A texconv started by this thread: pass it on to the job's parent.
      if (child) {
        require("worker_threads").parentPort?.postMessage({ child, live });
        return;
      }
      let cb = waiting.get(id);
      waiting.delete(id);
      w.idle = true;
      if (error) cb.reject(Error(error));
      else cb.resolve(result);
      pump();
    });
    w.on("error", (e) => {
      for (let [id, cb] of waiting)
        if (cb.w === w) (waiting.delete(id), cb.reject(e));
    });
    workers.push(w);
  }
  function pump() {
    for (let w of workers) {
      if (!queue.length) return;
      if (!w.idle) continue;
      let job = queue.shift();
      w.idle = false;
      waiting.set(job.id, { ...job, w });
      w.postMessage({ id: job.id, task: job.task });
    }
  }
  return {
    size,
    run: (task) =>
      new Promise((resolve, reject) => {
        queue.push({ id: next++, task, resolve, reject });
        pump();
      }),
    close: () => Promise.all(workers.map((w) => w.terminate())),
  };
}
module.exports = { pool };
