// Scan speed and time-left accuracy on a synthetic CK3-style mod list: script,
// localisation and texture files, with every tenth mod four times larger.
// Usage: node tests/bench-ck3.js [mods=150] [textureKiB=64] [definitionsPerFile=40]
// MODSCOPE_ROOT=<other checkout> runs the same workload against that code;
// MODSCOPE_SCAN_THREADS=0 forces a single thread.
const root =
    process.env.MODSCOPE_ROOT || require("path").resolve(__dirname, ".."),
  f = require(root + "/tests/fixture.js")(),
  { scan } = require(root + "/core/scan"),
  { join } = require("path"),
  fs = require("fs");
const [N = 150, kib = 64, defs = 40] = process.argv.slice(2).map(Number);
(async () => {
  const content = join(f.lib, "workshop/content/1158310"),
    enabled = [];
  for (let i = 100; i < 100 + N; i++) {
    const d = join(content, String(i));
    f.put(
      join(d, "descriptor.mod"),
      `name="Mod ${i}"\nremote_file_id="${i}"\n`,
    );
    enabled.push(`mod/ugc_${i}.mod`);
    for (let k = 0; k < 25 * (i % 10 === 0 ? 4 : 1); k++) {
      let body = "";
      for (let e = 0; e < defs; e++)
        body += `mod${i}_trait_${k}_${e} = {\n\tcategory = personality\n\tdiplomacy = ${e}\n\topposites = { trait_${(e + 1) % 40} }\n\ttriggered_desc = { trigger = { has_trait = brave } desc = trait_${e}_desc }\n}\n`;
      f.put(join(d, "common/traits", `${i}_${k}.txt`), body);
      let ev = `namespace = mod${i}\n`;
      for (let e = 0; e < 10; e++)
        ev += `mod${i}.${k * 100 + e} = {\n\ttype = character_event\n\ttrigger = { has_trait = mod${i}_trait_${k}_${e} }\n\toption = { name = mod${i}.${e}.a add_prestige = 100 }\n}\n`;
      f.put(join(d, "events", `${i}_${k}.txt`), ev);
      let loc = "\uFEFFl_english:\n";
      for (let e = 0; e < 60; e++)
        loc += ` mod${i}.${k}.${e}.t:0 "Event title ${e} for mod ${i}"\n`;
      f.put(join(d, "localization/english", `mod${i}_${k}_l_english.yml`), loc);
      f.put(
        join(d, "gfx/interface", `${i}_${k}.dds`),
        Buffer.alloc(kib * 1024, k),
      );
    }
  }
  f.put(
    join(f.user, "dlc_load.json"),
    JSON.stringify({ enabled_mods: enabled }),
  );
  for (const [label, deep] of [
    ["first scan", true],
    ["second scan", true],
    ["repeat scan (cached)", false],
  ]) {
    const ticks = [],
      t0 = Date.now();
    const r = await scan(f.g, f.db, deep, (x) => {
      if ("eta" in x) ticks.push({ t: Date.now(), eta: x.eta });
    });
    const end = Date.now(),
      total = end - t0,
      errs = ticks
        .filter((k) => k.eta != null && k.t - t0 > 0.1 * total)
        .map((k) => Math.abs(k.eta - (end - k.t)) / total),
      at = (q) => {
        const k = ticks.find((x) => x.t - t0 >= q * total && x.eta != null);
        return k
          ? `${(k.eta / 1000).toFixed(1)}/${((end - k.t) / 1000).toFixed(1)} s`
          : "-";
      };
    console.log(
      JSON.stringify({
        label,
        mods: r.mods.length,
        files: r.count,
        ms: total,
        timing: r.timing,
        rssMiB: Math.round(process.memoryUsage().rss / 1048576),
        ...(ticks.length && {
          "estimate/actual left at 25%": at(0.25),
          "at 50%": at(0.5),
          "at 75%": at(0.75),
          meanErrorPct: +(
            (100 * errs.reduce((a, b) => a + b, 0)) /
            Math.max(1, errs.length)
          ).toFixed(1),
        }),
      }),
    );
  }
  fs.rmSync(f.root, { recursive: true, force: true });
})();
