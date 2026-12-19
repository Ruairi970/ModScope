// Worst-case handoff benchmark: 128 CK3 mods with heavy overlap, enough to hit
// the evidence cap. Measures the scan result size, how long the window takes to
// show it, a small save, the Findings render and the migration from the old
// single IndexedDB record. Usage: node tests/bench-ui.js [mods=128] [--json]
// MODSCOPE_ROOT=<other checkout> runs the same workload against that code.
const fs = require("fs"),
  p = require("path"),
  os = require("os"),
  http = require("http"),
  { join: j } = p;
const root = process.env.MODSCOPE_ROOT || p.resolve(__dirname, "..");
const N = Number(process.argv[2]) || 128;
const put = (f, t) => {
  fs.mkdirSync(p.dirname(f), { recursive: true });
  fs.writeFileSync(f, t);
};
function fixture(dir) {
  const lib = j(dir, "steamapps"),
    game = j(lib, "common/CK3"),
    content = j(lib, "workshop/content/1158310"),
    user = j(dir, "user"),
    enabled = [];
  for (let k = 0; k < 8; k++)
    put(
      j(game, "game/common/culture/cultures", `0${k}_vanilla.txt`),
      `culture_${k} = { color = { 0.1 0.1 0.1 } }\n`,
    );
  for (let m = 0; m < N; m++) {
    const id = String(3000000000 + m),
      d = j(content, id);
    put(
      j(d, "descriptor.mod"),
      `name="Big Mod ${m}"\nsupported_version="1.19.*"\nremote_file_id="${id}"\n`,
    );
    for (let k = 0; k < 100; k++)
      put(
        j(d, `common/scripted_effects/m${m}_${k}.txt`),
        `effect_${m}_${k}_a = { add_gold = ${k} }\neffect_${m}_${k}_b = { add_prestige = ${k} }\n`,
      );
    // Half of each mod's trait keys are shared with every other mod, in files
    // of its own, so every key is a definition overlap; the other half are its own.
    for (let k = 0; k < 30; k++) {
      let body = "";
      for (let h = 0; h < 100; h++)
        body += `trait_s${k}_${h} = { cost = ${m} opposites = { missing_trait_${m}_${k}_${h} } }\n`;
      for (let h = 0; h < 100; h++)
        body += `trait_m${m}_${k}_${h} = { cost = ${h} }\n`;
      put(j(d, `common/traits/m${m}_${k}.txt`), body);
    }
    for (let k = 0; k < 8; k++)
      put(
        j(d, "common/culture/cultures", `0${k}_vanilla.txt`),
        `culture_${k} = { color = { 0.${m % 9} 0.2 0.2 } }\n`,
      );
    let loc = "\uFEFFl_english:\n";
    for (let k = 0; k < 500; k++) loc += ` shared_key_${k}:0 "Text ${m}"\n`;
    put(j(d, `localization/english/m${m}_l_english.yml`), loc);
    let ev = `namespace = m${m}\n`;
    for (let h = 0; h < 60; h++)
      ev += `m${m}.${h} = { type = character_event trigger = { exists = trait:absent_${m}_${h} } }\n`;
    put(j(d, `events/m${m}.txt`), ev);
    put(
      j(user, `mod/ugc_${id}.mod`),
      `name="x"\npath="${d}"\nremote_file_id="${id}"\n`,
    );
    enabled.push(`mod/ugc_${id}.mod`);
  }
  put(j(user, "dlc_load.json"), JSON.stringify({ enabled_mods: enabled }));
  return {
    id: "1158310",
    name: "CK3",
    dir: game,
    lib,
    user,
    version: "1.19.0.6",
  };
}
const mb = (x) => +(Buffer.byteLength(x) / 1048576).toFixed(1);
(async () => {
  const tmp = fs.mkdtempSync(j(os.tmpdir(), "ms-bench-ui-")),
    out = {};
  try {
    const g = fixture(tmp),
      db = j(tmp, "index.db"),
      { scan } = require(root + "/core/scan");
    let t = performance.now();
    const s = await scan(g, db, true);
    out.scanS = +((performance.now() - t) / 1000).toFixed(2);
    out.findings = s.findings.length;
    out.files = s.count;
    out.resultMB = mb(JSON.stringify(s));
    for (const k of ["findings", "owners", "index", "mods"])
      out[k + "MB"] = s[k] ? mb(JSON.stringify(s[k])) : 0;
    // What the window receives: the worker's own shaping, where it exists.
    let ship = s;
    try {
      ship = require(root + "/core/store").ship(s, db, g.dir);
    } catch {}
    const text = typeof ship === "string" ? ship : JSON.stringify(ship);
    out.shippedMB = mb(text);
    // Structured clone stands in for each IPC hop (worker -> main -> window).
    t = performance.now();
    structuredClone(typeof ship === "string" ? { __json: text } : ship);
    out.cloneMs = Math.round(performance.now() - t);
    out.peakRssMiB = Math.round(process.resourceUsage().maxRSS / 1024);
    Object.assign(out, await windowBench(text, g, typeof ship === "string"));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  if (process.argv.includes("--json")) console.log(JSON.stringify(out));
  else console.table(out);
  // Regression guard. Limits leave room for slower machines.
  if (process.argv.includes("--check")) {
    const over = Object.entries({
      shippedMB: 25,
      cloneMs: 200,
      smallSaveMs: 100,
      findingsRenderMs: 500,
      startupFirstDrawS: 1,
      migrationS: 5,
    }).filter(([k, max]) => !(out[k] <= max));
    if (over.length) {
      console.error(
        "Over budget: " +
          over.map(([k, m]) => `${k} ${out[k]} > ${m}`).join(", "),
      );
      process.exit(1);
    }
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

// The real ui/ in Chromium with window.api stubbed to return the scan result.
async function windowBench(text, g, asText) {
  const { chromium } = require("playwright");
  const ui = j(root, "ui"),
    server = http
      .createServer((q, r) => {
        if (q.url === "/__scan") return r.end(text);
        let f = j(ui, decodeURIComponent(q.url.split("?")[0]));
        if (q.url === "/") f = j(ui, "index.html");
        if (!f.startsWith(ui) || !fs.existsSync(f))
          return r.writeHead(404).end();
        let body = fs.readFileSync(f);
        // The page's CSP blocks fetch; this stub's fetch stands in for IPC.
        if (f.endsWith(".html"))
          body = String(body).replace(
            /<meta\s+http-equiv="Content-Security-Policy"[^>]*>/s,
            "",
          );
        r.end(body);
      })
      .listen(0);
  const url = "http://127.0.0.1:" + server.address().port + "/";
  const browser = await chromium.launch(
    process.env.CHROMIUM_PATH
      ? { executablePath: process.env.CHROMIUM_PATH }
      : {},
  );
  const res = {};
  try {
    const page = await browser.newPage();
    await page.addInitScript(
      ({ g, asText }) => {
        window.api = {
          progress() {},
          path: () => "",
          async call(op) {
            if (op === "discover")
              return { games: [{ ...g, supported: true }], errors: [] };
            if (op === "scan") {
              // Over HTTP, not the test driver: the driver's channel is far slower
              // than Electron IPC and would hide the window's own cost.
              let t = await (await fetch("/__scan")).text();
              return asText ? { __json: t } : JSON.parse(t);
            }
            if (op === "modlist") return { backups: [], mods: [] };
            return null;
          },
        };
      },
      { g, asText },
    );
    await page.goto(url);
    await page.waitForFunction(() => typeof go === "function" && db);
    // First run: skip setup, scan, and time click to result.
    let t0 = Date.now();
    await page.evaluate(async () => {
      state.setup = true;
      await scan();
    });
    res.scanToResultS = +((Date.now() - t0) / 1000).toFixed(2);
    res.smallSaveMs = await page.evaluate(async () => {
      d.ignored.push("x");
      let t = performance.now();
      await persist();
      return Math.round(performance.now() - t);
    });
    res.findingsRenderMs = await page.evaluate(() => {
      let t = performance.now();
      go(3);
      return Math.round(performance.now() - t);
    });
    // Startup with the stored record: first draw, then the scan on screen.
    await page.reload();
    t0 = Date.now();
    await page.waitForFunction(() => document.querySelector("#game"));
    res.startupFirstDrawS = +((Date.now() - t0) / 1000).toFixed(2);
    await page.waitForFunction(() => typeof d === "object" && d && s?.findings);
    res.startupToScanS = +((Date.now() - t0) / 1000).toFixed(2);
    // Migration of an old single record holding this scan.
    if (await page.evaluate(() => typeof record === "function"))
      res.migrationS = await page.evaluate(async () => {
        await storage("/old", { ...d, scan: s });
        let t = performance.now();
        await record("/old");
        let [ui, gone] = await readKeys(["ui:/old", "/old"]);
        if (!ui || gone) throw Error("Migration failed");
        return +((performance.now() - t) / 1000).toFixed(2);
      });
  } finally {
    await browser.close();
    server.close();
  }
  return res;
}
