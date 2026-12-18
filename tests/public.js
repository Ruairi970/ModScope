// Optional integration replay. Nothing is downloaded without --fetch.
// No third-party source or log text is stored in the distribution.
const { scan } = require("../core/scan"),
  { diagnose } = require("../core/diagnostics");
const { definitions } = require("../core/xcom");
const fs = require("node:fs"),
  p = require("node:path"),
  os = require("node:os"),
  assert = require("node:assert/strict");
const { createHash } = require("node:crypto"),
  { execFileSync } = require("node:child_process");
const input = process.env.MODSCOPE_SAMPLES;
const online = process.argv.includes("--fetch");
const core = "JediNick/AGOT_Submod_Core",
  hl = "X2CommunityCore/X2WOTCCommunityHighlander",
  lw = "long-war-2/lwotc";
const fixtures = [
  [core, "descriptor.mod", "553c5051e402d157dcc7bd457d6e0554785c299e"],
  [
    core,
    "common/scripted_effects/00_agot_death_effects.txt",
    "87a226bfacb9939c796bd14289b24353e02d6d39",
  ],
  [
    core,
    "common/genes/05_genes_special_accessories_clothes.txt",
    "2a1ded4606bf16aee16310519456c82c63c0473e",
  ],
  [
    core,
    "common/scripted_triggers/agot_plus_loaded.txt",
    "5568dcc75da6b5399d7a02e6db3e31f049de40dc",
  ],
  [
    core,
    "common/scripted_triggers/00_kingsguard_trigger.txt",
    "17d32b18db04b6fbc69289ed6724ab65423a4e77",
  ],
  [
    core,
    "common/scripted_triggers/core_artifact_triggers.txt",
    "7f002d1ffd333ecea08ef63a405e594c808ed428",
  ],
  [
    core,
    "common/scripted_triggers/00_agot_crown_triggers.txt",
    "684cfed2a4c707bcfbf0eaff51cb1e7f6cf78102",
  ],
  [
    hl,
    "X2WOTCCommunityHighlander/Config/XComGame.ini",
    "ae67b36807a4bef661cca1dc18cf5ca3829f08c9",
  ],
  [
    hl,
    "X2WOTCCommunityHighlander/Config/XComEngine.ini",
    "1fb43d6d6c57979cab99b5a778611b0f86fa499a",
  ],
  [
    lw,
    "LongWarOfTheChosen/Config/XComGame.ini",
    "6f91148681ebdab471fbb30e8841eb78d936d58e",
  ],
  [
    lw,
    "LongWarOfTheChosen/Config/XComEngine.ini",
    "dc3d8a633e3329bb35e201a4d1328a7b5f9e065a",
  ],
];
function download(url) {
  return execFileSync(
    "curl",
    [
      "--proto",
      "=https",
      "-fsSL",
      "--max-time",
      "30",
      "--max-filesize",
      "4194304",
      url,
    ],
    { maxBuffer: 4194304 },
  );
}
function cached(name) {
  const f = p.join(input, name),
    s = fs.lstatSync(f);
  if (!s.isFile() || s.size > 4194304)
    throw Error("Invalid local sample: " + name);
  return fs.readFileSync(f);
}
function blob(repo, path, sha) {
  let b;
  if (online) {
    try {
      const json = JSON.parse(
        download("https://api.github.com/repos/" + repo + "/git/blobs/" + sha),
      );
      b = Buffer.from(json.content, "base64");
    } catch {
      b = download(
        "https://raw.githubusercontent.com/" +
          repo +
          "/" +
          (repo === core ? "main" : repo === lw ? "devel" : "master") +
          "/" +
          path,
      );
    }
  } else
    b = cached(
      repo === core
        ? "ck3research/public/" + path
        : "xcomresearch/" + (repo === lw ? "lw" : "") + p.basename(path),
    );
  assert.equal(
    createHash("sha1")
      .update("blob " + b.length + "\0")
      .update(b)
      .digest("hex"),
    sha,
    "Sample drift in " + path,
  );
  return b;
}
function issue(repo, id, file) {
  const item = online
    ? JSON.parse(
        download("https://api.github.com/repos/" + repo + "/issues/" + id),
      )
    : JSON.parse(cached("logresearch/" + file)).find((x) => x.number === id);
  assert.equal(item.html_url, "https://github.com/" + repo + "/issues/" + id);
  const blocks = [
    ...item.body.matchAll(
      new RegExp("\x60{3}[^\\n]*\\r?\\n([\\s\\S]*?)\x60{3}", "g"),
    ),
  ];
  assert.equal(blocks.length, 2, "Public report changed");
  return blocks.map((x) => x[1].trim()).join("\n\n");
}
async function replay() {
  if (!online && !input)
    throw Error(
      "Supply --fetch or set MODSCOPE_SAMPLES to the replay cache. See docs/Public-validation.md.",
    );
  const root = fs.mkdtempSync(p.join(os.tmpdir(), "ms-replay-"));
  function put(f, b) {
    fs.mkdirSync(p.dirname(f), { recursive: true });
    fs.writeFileSync(f, b, { flag: "wx" });
  }
  try {
    const ck = p.join(root, "mod", "AGOT_Submod_Core"),
      xcom = p.join(root, "XCom2-WarOfTheChosen", "XComGame", "Mods");
    for (let [repo, file, sha] of fixtures)
      put(p.join(repo === core ? ck : xcom, file), blob(repo, file, sha));
    const run = (id, order, opts = {}) =>
      scan({ id, dir: root, user: root, order, ...opts }, ":memory:", true);
    const s = await run("1158310", [ck], { version: "1.19.0" });
    assert.deepEqual(s.errors, []);
    assert.deepEqual(
      s.mods.map((x) => [x.name, x.id, x.version, x.supported]),
      [["AGOT Submod Core", "3034473189", "1.5.4", "1.19.*"]],
    );
    assert(
      s.owners.is_agot_plus_loaded_trigger?.some(
        (x) => x.role === "definition",
      ),
    );
    assert(
      s.findings.some(
        (x) => x.category === "Dependency" && x.title.includes("2962333032"),
      ),
    );
    console.log(
      "AGOT Submod Core",
      s.count,
      "verified files, AGOT absent, unresolved reference observations",
      s.findings.filter((x) => x.category === "References").length,
    );
    const paths = ["X2WOTCCommunityHighlander", "LongWarOfTheChosen"].map((x) =>
      p.join(xcom, x),
    );
    // Source trees contain config files, no Steam-generated descriptors. Reconstruct their IDs only.
    for (let dir of paths)
      put(
        p.join(dir, p.basename(dir) + ".XComMod"),
        "[mod]\nTitle=" + p.basename(dir),
      );
    let r = await run("268500", paths, { wotc: true });
    assert.deepEqual(r.errors, []);
    const long = r.mods.find((x) => x.id === "LongWarOfTheChosen");
    assert.equal(long.highlanderMin, "1.32.0");
    assert.equal(long.requires.length, 5);
    assert.equal(long.incompatible.length, 19);
    assert.equal(
      r.findings.filter(
        (f) => f.category === "Dependency" && f.title.startsWith("Missing"),
      ).length,
      4,
    );
    const classes = definitions(
      "config/xcomengine.ini",
      fs.readFileSync(p.join(paths[1], "Config/XComEngine.ini"), "utf8"),
    ).filter((x) => x.base && x.to && x.op === "+");
    assert.equal(classes.length, 15);
    assert(
      !r.findings.some(
        (f) =>
          f.category === "Definitions" && f.title.includes("Competing class"),
      ),
    );
    console.log(
      "LWOTC + Highlander",
      classes.length,
      "class additions, 5 required, 4 absent, 19 incompatibility declarations, minimum",
      long.highlanderMin,
    );
    for (let [repo, id, name] of [
      [hl, 1561, "xcom"],
      ["UnlimitedHugs/RimworldHugsLib", 114, "hugs"],
    ]) {
      const f = p.join(root, name + ".log");
      put(f, issue(repo, id, name));
      const result = await diagnose([f], { mods: [] });
      assert.deepEqual(result.errors, []);
      assert.equal(result.groups.length, name === "hugs" ? 2 : 0);
      for (const g of result.groups) {
        assert.equal(g.category, "Publication error");
        assert.equal(g.severity, "Low");
        assert(g.stack.length > 0);
      }
      console.log(
        repo,
        id,
        result.groups.map((g) => [g.category, g.severity, g.stack.length]),
      );
    }
    const html = (
      online
        ? download(
            "https://steamcommunity.com/sharedfiles/filedetails/?id=3348448747",
          )
        : cached("xcomresearch/marcollection")
    ).toString();
    assert(html.includes("Marbozir's Amalgamation Modlist"));
    const ids = [
      ...html.matchAll(/id="sharedfile_(\d+)"\s+class="collectionItem"/g),
    ].map((m) => m[1]);
    assert.equal(ids.length, 481, "Collection changed or markup unavailable");
    assert.equal(new Set(ids).size, ids.length);
    // Replay membership only, not subscriptions, installed content, activation, or playset order.
    const lib = p.join(root, "library", "steamapps"),
      dir = p.join(lib, "common", "XCOM 2");
    fs.mkdirSync(dir, { recursive: true });
    for (let id of ids)
      fs.mkdirSync(p.join(lib, "workshop/content/268500", id), {
        recursive: true,
      });
    let inventory = await scan(
      { id: "268500", lib, dir, user: dir, wotc: true },
      ":memory:",
      true,
    );
    assert.equal(inventory.mods.length, ids.length);
    assert(
      inventory.mods.every(
        (m) =>
          m.enabled == null && m.subscribed == null && m.status === "Empty",
      ),
    );
    console.log(
      "Marbozir collection",
      ids.length,
      "IDs in reconstructed empty folders, no assumed active mods",
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}
replay().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
