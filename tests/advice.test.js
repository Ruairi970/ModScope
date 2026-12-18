// Synthetic cases for the suggested fix attached to each grouped log message.
const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("fs"),
  { join } = require("path");
const fixture = require("./fixture"),
  { scan } = require("../core/scan"),
  { diagnose } = require("../core/diagnostics"),
  { troubleshoot } = require("../ui/lab");

function scenario(t, id = "1158310") {
  const f = fixture(),
    dir = join(f.root, "local"),
    g = { dir: f.dir, user: f.user, id, order: [], extra: [dir] };
  t.after(() => fs.rmSync(f.root, { recursive: true, force: true }));
  function mod(name, files, active = true) {
    let path = join(dir, name);
    if (active) g.order.push(path);
    for (let [k, v] of Object.entries(files)) f.put(join(path, k), v);
  }
  async function logs(text) {
    let s = await scan(g, f.db);
    f.put(f.log, text);
    return { s, d: await diagnose([f.log], s) };
  }
  return { ...f, g, mod, logs };
}
const ck = (name, files = {}) => ({
  "descriptor.mod": 'name="' + name + '"',
  ...files,
});
const about = (id) =>
  "<ModMetaData><name>" +
  id +
  "</name><packageId>me." +
  id +
  "</packageId><supportedVersions><li>1.5</li></supportedVersions></ModMetaData>";
const group = (d, re) => d.groups.find((x) => re.test(x.key));

test("Missing trigger defined only by a disabled mod suggests enabling it", async (t) => {
  let f = scenario(t);
  f.mod(
    "Oaths",
    ck("Oaths", {
      "common/scripted_triggers/a.txt": "oath_kept_trigger = { always = yes }",
    }),
    false,
  );
  f.mod(
    "Knights",
    ck("Knights", {
      "events/k.txt": "knight.1 = { trigger = { oath_kept_trigger = yes } }",
    }),
  );
  let { s, d } = await f.logs(
    "[11:00:00] Script error: Unknown trigger oath_kept_trigger\n",
  );
  let x = group(d, /oath_kept/);
  assert.equal(x.fix.kind, "enable");
  assert.equal(x.fix.strength, "Strong");
  assert.match(x.action, /^Enable "Oaths"/);
  assert.match(x.action, /disable "Knights"/);
  assert.ok(x.guidance, "generic guidance is kept");
  let knights = s.mods.findIndex((m) => m.name === "Knights");
  let row = troubleshoot(s, d, null, "crash on start").find(
    (r) => r.name === "Knights",
  );
  assert.ok(row, "the referencing mod is listed");
  assert.equal(row.action, x.action);
  assert.ok(x.fix.targets.includes(knights));
});

test("Missing identifier with a loaded definition points at the file instead", async (t) => {
  let f = scenario(t);
  f.mod(
    "Oaths",
    ck("Oaths", {
      "common/scripted_triggers/a.txt": "oath_kept_trigger = { always = yes }",
    }),
  );
  let { d } = await f.logs(
    "[11:00:00] Script error: Unknown trigger oath_kept_trigger\n",
  );
  let x = group(d, /oath_kept/);
  assert.equal(x.fix.kind, "inspect");
  assert.match(x.action, /common\/scripted_triggers\/a\.txt/);
  assert.notEqual(x.fix.strength, "Strong");
});

test("A replace_path that removes a base definition names the replacing mod", async (t) => {
  let f = scenario(t);
  f.put(join(f.dir, "game/common/culture/cultures/base.txt"), "saltfolk={}");
  f.mod(
    "Total",
    ck("Total", {
      "descriptor.mod": 'name=Total replace_path="common/culture/cultures"',
    }),
  );
  f.mod(
    "Addon",
    ck("Addon", { "events/b.txt": "island.7 = { culture = saltfolk }" }),
  );
  let { d } = await f.logs("[13:20:00] Failed to fetch culture saltfolk");
  let x = group(d, /saltfolk/);
  assert.equal(x.fix.kind, "order");
  assert.match(x.action, /^"Total"/);
  assert.match(x.action, /disable "Addon"/);
});

test("Two loaded definitions of a duplicate ID suggest keeping one or patching", async (t) => {
  let f = scenario(t);
  f.mod("A", ck("Alpha", { "events/a.txt": "dup.1 = { }" }));
  f.mod("B", ck("Beta", { "events/b.txt": "dup.1 = { }" }));
  let { d } = await f.logs(
    "[11:00:01] Error: Duplicate event dup.1 already defined\n",
  );
  let x = group(d, /dup\.1/);
  assert.equal(x.fix.kind, "choose");
  assert.match(
    x.action,
    /"Alpha" \(position 1\) and "Beta" \(position 2\) both define dup\.1/,
  );
});

test("RimWorld cross-reference and Harmony failures get specific fixes", async (t) => {
  let f = scenario(t, "294100");
  f.mod(
    "Core",
    {
      "About/About.xml": about("core"),
      "Defs/a.xml":
        "<Defs><ThingDef><defName>SteelBeam</defName></ThingDef></Defs>",
    },
    false,
  );
  f.mod("Build", { "About/About.xml": about("build") });
  let { d } = await f.logs(
    "RimWorld 1.5.4000\nCould not resolve cross-reference to Verse.ThingDef named SteelBeam (wanter=products)\n[Build] Harmony patch failed: Exception in Patch\n",
  );
  let ref = group(d, /SteelBeam/);
  assert.equal(ref.fix.kind, "enable");
  assert.match(ref.action, /Enable "core"/);
  let patch = group(d, /Harmony/);
  assert.equal(patch.fix.kind, "update");
  assert.match(patch.action, /Update "build"/);
});

test("Lines without exact evidence keep the generic category advice", async (t) => {
  let f = scenario(t);
  f.mod("Knights", ck("Knights", { "events/k.txt": "knight.1 = { }" }));
  let { d } = await f.logs(
    "[11:00:00] Failed to compile shader\n[11:00:01] Out of memory\n",
  );
  for (let x of d.groups) {
    assert.equal(x.fix, undefined);
    assert.equal(x.guidance, undefined);
  }
});

test("Skyrim missing master names the dependent plugin and the order fix", async (t) => {
  const f = fixture(),
    data = join(f.root, "Skyrim", "Data");
  t.after(() => fs.rmSync(f.root, { recursive: true, force: true }));
  function plugin(...masters) {
    let header = Buffer.alloc(24);
    header.write("TES4");
    let body = Buffer.concat(
      masters.map((m) => {
        let b = Buffer.alloc(7 + m.length);
        b.write("MAST");
        b.writeUInt16LE(m.length + 1, 4);
        b.write(m, 6);
        return b;
      }),
    );
    header.writeUInt32LE(body.length, 4);
    return Buffer.concat([header, body]);
  }
  f.put(join(data, "Amber.esp"), plugin("Emerald.esm"));
  f.put(join(data, "Emerald.esm"), plugin());
  const g = {
    id: "489830",
    dir: join(f.root, "Skyrim"),
    user: f.user,
    config: join(f.user, "unused.cfg"),
    extra: [],
    order: [join(data, "Amber.esp"), join(data, "Emerald.esm")],
  };
  let s = await scan(g, f.db);
  f.put(f.log, "Error: missing master Emerald.esm required by Amber.esp\n");
  let d = await diagnose([f.log], s),
    x = d.groups[0];
  assert.match(x.action, /Emerald\.esm/);
  assert.match(x.action, /Amber\.esp/);
  assert.equal(x.fix.kind, "order");
  assert.match(
    x.action,
    /^Move "Emerald\.esm" \(position 2\) above "Amber\.esp"/,
  );
  fs.rmSync(join(data, "Emerald.esm"));
  g.order = [join(data, "Amber.esp")];
  s = await scan(g, f.db);
  d = await diagnose([f.log], s);
  assert.equal(d.groups[0].fix.kind, "install");
  assert.match(d.groups[0].action, /^Install Emerald\.esm, which "Amber\.esp"/);
});
