const fs = require("fs"),
  p = require("path"),
  os = require("os"),
  { fork } = require("child_process");
async function measure(n) {
  const root = fs.mkdtempSync(p.join(os.tmpdir(), "ms-perf-")),
    base = process.env.MODSCOPE_ROOT || p.resolve(__dirname, ".."),
    g = { id: "0", dir: root, order: [] };
  try {
    for (let i = 0; i < n; i++) {
      let path = p.join(root, "mods", "Pack" + i);
      fs.mkdirSync(path, { recursive: true });
      g.order.push(path);
      fs.writeFileSync(
        p.join(path, "config" + i + ".ini"),
        "[graphics" + i + "]\nshadow=high\n",
      );
      fs.writeFileSync(
        p.join(path, "data" + i + ".json"),
        JSON.stringify({ ["object" + i]: { value: i } }),
      );
      for (let k = 0; k < 10 + (i % 8); k++)
        fs.writeFileSync(
          p.join(path, "tex" + i + "-" + k + ".dds"),
          Buffer.alloc(
            k === 1 ? 65536 : k === 2 ? 8192 : 256 + (i % 7) * 400,
            k,
          ),
        );
      if (i % 5 === 0)
        fs.writeFileSync(p.join(path, "shared.dds"), Buffer.alloc(4096, 1));
    }
    const { scan } = require(p.join(base, "core/scan"));
    let data = { mods: n };
    for (let mode of ["initial", "repeat"]) {
      let cpu = process.cpuUsage(),
        t = performance.now(),
        s = await scan(g, p.join(root, "idx.sqlite")),
        elapsed = performance.now() - t,
        u = process.cpuUsage(cpu);
      if (s.errors.length) throw Error(s.errors[0]);
      Object.assign(data, {
        files: s.count,
        [mode + "Ms"]: Math.round(elapsed),
        [mode + "CpuPct"]: Math.round((u.user + u.system) / elapsed / 10),
        hits: s.cached,
        peakMiB: Math.round(process.resourceUsage().maxRSS / 1024),
      });
    }
    process.send(data);
  } finally {
    fs.rmSync(root, { force: true, recursive: true });
  }
}
async function run() {
  let out = [];
  for (let n of [10, 50, 100, 250, 500, 1000]) {
    let lag = 0,
      t = performance.now(),
      tick = setInterval(() => {
        let now = performance.now();
        lag = Math.max(lag, now - t - 10);
        t = now;
      }, 10);
    let row = await new Promise((ok, bad) => {
      let child = fork(__filename, [n]);
      child.on("message", ok);
      child.on("exit", (x) => x && bad(Error("Fixture returned " + x)));
    });
    clearInterval(tick);
    row.hostTimerMaxDriftMs = Math.round(lag);
    out.push(row);
    console.log(row);
  }
  if (process.argv[2])
    fs.writeFileSync(process.argv[2], JSON.stringify(out, null, 2));
}
if (process.send) measure(Number(process.argv[2]));
else run();
