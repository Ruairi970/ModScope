const f = require("./fixture")(),
  { scan } = require("../core/scan"),
  { join } = require("path");
(async () => {
  for (let i = 0; i < 200; i++)
    for (let k = 0; k < 50; k++)
      f.put(
        join(f.dir, "mods", String(i), "data", i + "-" + k + ".bin"),
        Buffer.alloc(4096, i),
      );
  for (let deep of [true, false]) {
    let r = await scan({ id: "0", dir: f.dir }, f.db, deep);
    console.log({
      mods: r.mods.length,
      files: r.count,
      elapsedMs: r.elapsed,
      cacheHits: r.cached,
      errors: r.errors.length,
      rssMiB: Math.round(process.memoryUsage().rss / 1048576),
    });
  }
})();
