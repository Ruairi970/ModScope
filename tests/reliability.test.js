// Synthetic regression cases unless specified. No source material is executed.
const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("fs"),
  { join } = require("path");
const fixture = require("./fixture"),
  { scan } = require("../core/scan"),
  { diagnose, saveInfo } = require("../core/diagnostics"),
  {
    createLab,
    answer,
    changes,
    returned,
    snapshot,
    troubleshoot,
    investigationKey,
  } = require("../ui/lab");
function scenario(t, id = "1158310") {
  const f = fixture(),
    dir = join(f.root, "local"),
    g = { dir: f.dir, user: f.user, id, order: [], extra: [dir] };
  t.after(() => fs.rmSync(f.root, { recursive: true, force: true }));
  function mod(name, files, active = true) {
    let path = join(dir, name);
    if (active) g.order.push(path);
    for (let [k, v] of Object.entries(files)) f.put(join(path, k), v);
    return path;
  }
  return { ...f, g, mod, run: () => scan(g, f.db) };
}
test("Reconstructed Workshop declarations for AGOT family and missing parents", async (t) => {
  const f = scenario(t);
  const add = (name, id, on = true) =>
    f.mod(
      name,
      { "descriptor.mod": 'name="' + name + '" remote_file_id="' + id + '"' },
      on,
    );
  add("Conversion", "2962333032");
  add("Core", "3034473189", false);
  add("Plus", "2950245430");
  let s = await f.run();
  assert.deepEqual(s.mods[1].needs, [0, 2]);
  let warning = s.findings.find((x) =>
    x.title.includes("Disabled requirement"),
  );
  assert.equal(warning.strength, "Strong");
  assert.match(warning.details[0].source, /2950245430/);
});
test("Workshop statement applies to the two listed IDs, not their namesakes", async (t) => {
  let f = scenario(t);
  for (let id of ["2962333032", "3573203384", "2964619813"])
    f.mod("d" + id, {
      "descriptor.mod": 'name="Example" remote_file_id="' + id + '"',
    });
  let s = await f.run(),
    r = s.findings.filter((x) => x.category === "Incompatible");
  assert.equal(r.length, 1);
  assert.equal(r[0].strength, "Strong");
  assert.deepEqual(r[0].ids, [1, 2]);
});
test("Three providers, changed winner after order correction, disabled alternative", async (t) => {
  let f = scenario(t);
  for (let id of ["Overlay", "Art", "Base", "Inactive"])
    f.mod(
      id,
      {
        "descriptor.mod":
          'name="' +
          id +
          '" ' +
          (id === "Overlay" ? 'dependencies={"Base"}' : ""),
        "gfx/icon.dds": id,
      },
      id !== "Inactive",
    );
  let s = await f.run(),
    a = s.findings.find((x) => x.category === "Files");
  assert.ok(a.action.includes("Base"));
  assert.equal(
    a.details.filter((x) => x.effect === "Shadowed at this path").length,
    2,
  );
  assert.ok(s.order.preview.some((x) => x.includes("to Overlay")));
  assert.ok(!s.order.preview.some((x) => x.includes("Inactive")));
});
test("Suppressed base provider, log provenance, and a third restoring mod", async (t) => {
  let f = scenario(t);
  f.put(join(f.dir, "game/common/culture/cultures/base.txt"), "saltfolk={}");
  f.mod("Total", {
    "descriptor.mod": 'name=Total replace_path="common/culture/cultures"',
  });
  f.mod("Addon", { "events/b.txt": "island.7 = { culture = saltfolk }" });
  let s = await f.run(),
    x = s.findings.find((x) => x.category === "References");
  assert.match(x.title, /after replacement/);
  assert.equal(x.strength, "Strong");
  f.put(f.log, "[13:20:00] Failed to fetch culture saltfolk");
  let a = await diagnose([f.log], s);
  assert.deepEqual(
    a.rank.map((x) => x.name),
    ["Total", "Addon"],
  );
  assert.equal(a.rank[1].roles[0], "reference");
  f.mod("Bridge", { "common/culture/cultures/c.txt": "saltfolk={}" });
  let b = await f.run();
  assert.ok(!b.findings.some((x) => x.category === "References"));
});
test("CK3 title and character references stay in separate namespaces", async (t) => {
  let f = scenario(t);
  f.mod("Layer", {
    "events/b.txt":
      "island.7={ target=title:k_salt father=40741 add_trait=thorn }",
    "common/traits/t.txt": "k_salt={} thorn={}",
  });
  let issues = (await f.run()).findings.filter(
    (x) => x.category === "References",
  );
  assert.equal(issues.length, 2);
  assert.ok(issues.some((x) => x.title.includes("40741")));
  assert.ok(issues.some((x) => x.title.includes("k_salt")));
});
test("CK3 1.20 explicit event priority separate from duplicate fallback", async (t) => {
  let f = scenario(t);
  f.mod("Layer", { "events/b.txt": "island.7={ id_override_priority=10 }" });
  f.mod("New", { "events/a.txt": "island.7={ x=2 }" });
  f.g.version = "1.20.2";
  assert.equal(
    (await f.run()).findings.find((x) => x.category === "Definitions").severity,
    "Informational",
  );
  f.g.version = "1.19.1";
  assert.equal(
    (await f.run()).findings.find((x) => x.category === "Definitions").severity,
    "Moderate",
  );
});
test("Plaintext CK3 save reports missing and disabled entries without changing bytes", (t) => {
  let f = scenario(t),
    src =
      'SAV0100\nmeta_data={ version="1.20.2" mods={ "Removed" "Off" } dlcs={"Rulers"} }';
  f.put(f.log, src);
  let info = saveInfo(
    f.log,
    { mods: [{ alias: ["off"], enabled: false }] },
    f.g,
  );
  assert.deepEqual(
    info.mods.map((m) => m.status),
    ["Missing or external", "Disabled"],
  );
  assert.equal(fs.readFileSync(f.log, "utf8"), src);
});
test("RimWorld 1.5 uses highest compatible older default and ignores newer versions", async (t) => {
  let f = scenario(t, "294100");
  f.g.version = "1.5.3000";
  for (let id of ["A", "B"]) {
    let def = (name) =>
      "<Defs><ThingDef><defName>" +
      name +
      "</defName><label>" +
      id +
      "</label></ThingDef></Defs>";
    f.mod(id, {
      "About/About.xml":
        "<ModMetaData><packageId>test." + id + "</packageId></ModMetaData>",
      "1.4/Defs/x.xml": def("fallback"),
      "1.2/Defs/x.xml": def("obsolete"),
      "1.6/Defs/x.xml": def("future"),
    });
  }
  let s = await f.run();
  assert.equal(s.mods[0].selectedFolder, "1.4");
  assert.deepEqual(
    s.findings.filter((x) => x.category === "Definitions").map((x) => x.title),
    ["Competing def/ThingDef/fallback"],
  );
});
test("RimWorld display name cannot satisfy a different package ID", async (t) => {
  let f = scenario(t, "294100");
  f.mod("A", {
    "About/About.xml":
      "<ModMetaData><packageId>other.a</packageId><name>fake.b</name></ModMetaData>",
  });
  f.mod("B", {
    "About/About.xml":
      "<ModMetaData><packageId>other.b</packageId><modDependencies><li><packageId>fake.b</packageId></li></modDependencies></ModMetaData>",
  });
  assert.ok((await f.run()).findings.some((x) => x.title.includes("fake.b")));
});
test("Zomboid nested Workshop folder with an unavailable server configuration", async (t) => {
  let f = scenario(t, "108600");
  delete f.g.order;
  f.g.lib = f.lib;
  f.g.config = join(f.root, "offline.ini");
  f.put(
    join(f.lib, "workshop/content/108600/900/mods/Tree/42/mod.info"),
    "name=Oak\nid=oak",
  );
  let s = await f.run();
  assert.equal(s.mods[0].enabled, null);
  assert.equal(s.mods[0].id, "oak");
  assert.ok(s.errors.some((x) => x.includes("Missing activation")));
});
test("Incomplete Workshop receipt and pending updates never prove subscription or activation", async (t) => {
  let f = scenario(t);
  delete f.g.order;
  f.g.lib = f.lib;
  f.g.user = join(f.root, "user2");
  for (let id of ["9", "1"])
    f.put(join(f.lib, "workshop/downloads/1158310", id, "temp"), "x");
  let s = await f.run();
  assert.ok(s.mods.some((m) => m.status === "Incomplete"));
  assert.ok(s.mods.some((m) => m.status === "Pending update"));
  assert.ok(s.mods.every((m) => m.enabled == null && m.subscribed === null));
});
test("Pinned slot reserves room for its later prerequisite", async (t) => {
  let f = scenario(t);
  f.mod("Blue", { "descriptor.mod": "name=Blue" });
  let pin = f.mod("Green", {
    "descriptor.mod": 'name=Green dependencies={"Red"}',
  });
  f.mod("Red", { "descriptor.mod": "name=Red" });
  f.g.pins = [pin];
  assert.deepEqual((await f.run()).order.result, [2, 1, 0]);
});
test("Activation and case-sensitive changes invalidate snapshots while returning issues retain keys", async (t) => {
  let f = scenario(t);
  let path = f.mod("Runner", {
    "descriptor.mod": 'name=One dependencies={"Other"}',
  });
  let a = await f.run();
  f.put(
    join(path, "descriptor.mod"),
    'name=One dependencies={"Other"} # change',
  );
  let b = await f.run();
  assert.notEqual(a.findings[0].id, b.findings[0].id);
  assert.ok(changes(snapshot(a), b).some((x) => x.includes("descriptor.mod")));
  f.g.order = [];
  let c = await f.run();
  assert.deepEqual(returned(b, [snapshot(b), snapshot(c), snapshot(a)]), [
    a.findings[0].title,
  ]);
  assert.notEqual(investigationKey(c), investigationKey(a));
});
test("Simulated two-mod interaction preserves essential conversion and required core", () => {
  let s = {
    mods: Array.from({ length: 10 }, (_, i) => ({
      name: String(i),
      path: String(i),
      enabled: true,
      needs: i === 1 ? [0] : [],
    })),
    order: { invalid: [] },
  };
  let l = createLab(s, "Delta", "test", null, [], [1]);
  assert.deepEqual(l.next, [0, 1]);
  for (let n = 0; n < 200 && !l.done; n++) {
    assert.deepEqual(l.next.slice(0, 2), [0, 1]);
    answer(l, l.next.includes(4) && l.next.includes(8) ? "Fail" : "Pass");
  }
  assert.ok(l.done);
  assert.deepEqual(l.current, [0, 1, 4, 8]);
});
test("Log chronology, different sessions, severity and game mismatch suppression", async (t) => {
  let f = scenario(t);
  f.mod("Court", { "events/a.txt": "crown.7={}" });
  f.put(
    f.log,
    "Crusader Kings III version 1.20.2\n[00:00:01] Failed context switch for crown.7\n[00:00:03] Failed context switch for crown.7\nException after death\n at Court.Update()\nStarting session\nRimWorld 1.6.0\nFatal: crown.7",
  );
  let s = await f.run(),
    d = await diagnose([f.log], s);
  assert.equal(d.sessions.length, 2);
  assert.equal(d.groups[0].count, 2);
  assert.equal(d.groups[1].stack.length, 1);
  assert.equal(d.sessions[1].excluded, true);
  assert.equal(d.groups.at(-1).matches.length, 0);
  assert.ok(
    troubleshoot(s, d, null, "death during event")[0].reasons.some((x) =>
      x.includes("association"),
    ),
  );
});
test("No success spam or frequency-based promotion of graphical symptoms", async (t) => {
  let f = scenario(t),
    msgs = [
      "Failed to compile shader",
      "Failed glow animation",
      "Missing river_node alias",
      "Invalid event target",
      "Null character reference",
      "Invalid is_vassal_of",
      "Missing tournament modifier",
      "Failed activity reference",
    ];
  f.put(
    f.log,
    "Finished with 0 errors and 0 warnings\n" +
      msgs.join("\n") +
      "\n" +
      "Failed glow animation\n".repeat(500),
  );
  let d = await diagnose([f.log], await f.run());
  assert.equal(d.groups.length, msgs.length);
  assert.equal(d.groups[1].count, 501);
  assert.equal(d.groups[1].severity, "Low");
  assert.deepEqual(d.rank, []);
});
