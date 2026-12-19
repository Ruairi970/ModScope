// Pool worker: runs one texture job at a time (see pool.js and ops.js).
const { parentPort, workerData } = require("worker_threads");
const ops = require("./ops");
const encode = workerData?.texconv
  ? require("./encode").encoder(workerData.texconv)
  : null;
parentPort.on("message", ({ id, task }) =>
  ops
    .run(task, { encode })
    .then((result) => parentPort.postMessage({ id, result }))
    .catch((e) => parentPort.postMessage({ id, error: e.message })),
);
