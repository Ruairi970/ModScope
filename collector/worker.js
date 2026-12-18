const { parentPort: port, workerData: data } = require("worker_threads");
async function run() {
  if (data.discover)
    return require("../core/discovery").discover(data.discover);
  return require("./collect").collect(data, (progress) =>
    port.postMessage({ progress }),
  );
}
run()
  .then((result) => port.postMessage({ result }))
  .catch((e) => port.postMessage({ error: e.message }));
