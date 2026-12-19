// Lean textures: DDS maths, byte-exact stripping, the read-only plan, and (from
// Phase 2) build, status and removal. Every DDS is generated here; no binary
// fixtures are kept in git.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("fs"),
  { join: j } = require("path");
const dds = require("../core/textures/dds");
const planner = require("../core/textures/plan");
const { scan } = require("../core/scan");
const fixture = require("./fixture");

const make = (o) => dds.make(o);

test("level sizes follow the block and pitch rules", () => {
  let f = { block: 8 };
  assert.equal(dds.levelSize(f, 4096, 4096), 1024 * 1024 * 8);
  assert.equal(dds.levelSize(f, 2, 1), 8);
  assert.equal(dds.levelSize({ block: 16 }, 10, 6), 3 * 2 * 16);
  assert.equal(dds.levelSize({ bpp: 24 }, 3, 2), 9 * 2);
  for (let [o, gpu] of [
    [{ width: 1024, height: 1024, mips: 11, format: "BC1" }, 699064],
    [{ width: 1024, height: 1024, mips: 11, format: "BC3" }, 1398128],
    [
      { width: 1024, height: 1024, mips: 11, format: "BC5", dx10: true },
      1398128,
    ],
    [
      { width: 1024, height: 1024, mips: 11, format: "BC7", dx10: true },
      1398128,
    ],
    [{ width: 256, height: 256, mips: 9, format: "A8R8G8B8" }, 349524],
  ]) {
    let i = dds.parse(make(o));
    assert.equal(i.gpu, gpu, o.format);
    assert.equal(i.layout, "exact");
    assert.equal(i.kind, "2d");
    assert.ok(i.full);
  }
  assert.equal(
    dds.parse(
      make({ width: 1024, height: 1024, mips: 11, format: "BC7", dx10: true }),
    ).format,
    "BC7_UNORM",
  );
  assert.equal(
    dds.parse(make({ width: 64, height: 64, format: "A8R8G8B8" })).fmt
      .compressible,
    true,
  );
});

test("cubemaps, arrays, volumes, padding and short files are recognised", () => {
  assert.equal(
    dds.parse(
      make({ width: 256, height: 256, mips: 9, format: "BC3", cube: true }),
    ).kind,
    "cubemap",
  );
  assert.equal(
    dds.parse(
      make({
        width: 256,
        height: 256,
        mips: 9,
        format: "BC3",
        dx10: true,
        cube: true,
      }),
    ).kind,
    "cubemap",
  );
  let arr = dds.parse(
    make({ width: 256, height: 256, format: "BC5", dx10: true, array: 4 }),
  );
  assert.equal(arr.kind, "array");
  assert.equal(arr.gpu, 4 * 64 * 64 * 16);
  assert.equal(
    dds.parse(make({ width: 64, height: 64, format: "BC1", volume: 8 })).kind,
    "volume",
  );
  assert.equal(
    dds.parse(
      make({ width: 512, height: 512, mips: 10, format: "BC3", pad: 16 }),
    ).layout,
    "padded",
  );
  assert.equal(
    dds.parse(
      make({ width: 512, height: 512, mips: 10, format: "BC3", cut: 16 }),
    ).layout,
    "short",
  );
  assert.throws(() => dds.parse(Buffer.alloc(128)), /Not a DDS/);
});

test("strip removes top levels byte-exactly and keeps the rest of the header", () => {
  for (let o of [
    { width: 4096, height: 2048, mips: 13, format: "BC3" },
    { width: 4096, height: 4096, mips: 13, format: "BC1" },
    { width: 2048, height: 2048, mips: 12, format: "BC7", dx10: true },
    { width: 2048, height: 2048, mips: 12, format: "BC5", dx10: true },
    { width: 1024, height: 1024, mips: 11, format: "A8R8G8B8" },
  ]) {
    let src = make(o),
      a = dds.parse(src),
      out = dds.strip(src, 1),
      b = dds.parse(out);
    assert.equal(b.width, o.width / 2);
    assert.equal(b.height, o.height / 2);
    assert.equal(b.mips, o.mips - 1);
    assert.equal(b.layout, "exact");
    assert.equal(b.format, a.format);
    assert.ok(
      out.subarray(b.header).equals(src.subarray(a.header + a.levels[0].bytes)),
    );
    assert.equal(
      out.readUInt32LE(20),
      a.fmt.block ? b.levels[0].bytes : (b.width * a.fmt.bpp) / 8,
    );
    // Every other header byte is identical.
    for (let off = 0; off < a.header; off += 4)
      if (![12, 16, 20, 28].includes(off))
        assert.equal(
          out.readUInt32LE(off),
          src.readUInt32LE(off),
          "offset " + off,
        );
    assert.equal(b.gpu, a.gpu - a.levels[0].bytes);
  }
  let two = dds.strip(
    make({ width: 4096, height: 4096, mips: 13, format: "BC3" }),
    2,
  );
  assert.equal(dds.parse(two).width, 1024);
});

test("strip refuses unsafe inputs", () => {
  const no = (o, k, re, floor) =>
    assert.throws(() => dds.strip(make(o), k, { floor }), re);
  no({ width: 2048, height: 2048, format: "BC3" }, 1, /mip levels/);
  no({ width: 512, height: 512, mips: 10, format: "BC3" }, 2, /under 256/);
  no(
    { width: 2048, height: 2048, mips: 12, format: "BC3", pad: 4 },
    1,
    /padded/,
  );
  no(
    { width: 2048, height: 2048, mips: 12, format: "BC3", cut: 4 },
    1,
    /short/,
  );
  no(
    { width: 512, height: 512, mips: 10, format: "BC3", cube: true },
    1,
    /cubemap/,
  );
  no(
    { width: 512, height: 512, format: "BC3", dx10: true, array: 2 },
    1,
    /array/,
  );
  // 1000 / 2 = 500 (ok), 1000 / 4 = 250, 1000 >> 3 = 125: not a multiple of 4.
  no(
    { width: 1000, height: 1000, mips: 10, format: "BC3" },
    3,
    /multiple of 4/,
    64,
  );
  assert.doesNotThrow(() =>
    dds.strip(make({ width: 1000, height: 1000, mips: 10, format: "BC3" }), 1),
  );
});

test("roles, areas and hard exclusions", () => {
  assert.equal(dds.role("gfx/models/x/sword_diffuse.dds"), "diffuse");
  assert.equal(dds.role("gfx/models/x/Sword_NORMAL.dds"), "normal");
  assert.equal(dds.role("gfx/models/x/sword.dds"), "other");
  assert.equal(dds.area("gfx/portraits/hair/a.dds"), "portraits");
  for (let x of [
    "gfx/map/terrain/a_diffuse.dds",
    "gfx/interface/icons/a.dds",
    "gfx/coat_of_arms/patterns/a.dds",
    "gfx/fx/a.dds",
    "gfx/fonts/a.dds",
    "gfx/cursors/a.dds",
    "gfx/models/x/heightmap_a.dds",
    "gfx/models/x/province_a.dds",
    "gfx/models/x/a_lookup.dds",
    "gfx/models/x/flatmap.dds",
    "gfx/models/x/colormap_x.dds",
    "gfx/models/x/indirection.dds",
    "gfx/models/x/a_mask.dds",
    // CK3 rejects compressed portrait colour palettes.
    "gfx/portraits/hair_palette.dds",
    "gfx/portraits/skin_palette.dds",
    "gfx/portraits/eye_palette.dds",
    "gfx/models/portraits/clothes/clothes_palette_x.dds",
  ])
    assert.ok(planner.excluded(x), x);
  assert.equal(planner.excluded("gfx/models/buildings/castle_diffuse.dds"), "");
});

// Vanilla ships BC3 for models diffuse/normal/properties, BC1 for "other".
function vanillaGfx(t) {
  let v = j(t.dir, "game", "gfx");
  for (let r of ["diffuse", "normal", "properties"])
    t.put(
      j(v, "models/vanilla/v_" + r + ".dds"),
      make({ width: 256, height: 256, mips: 9, format: "BC3" }),
    );
  t.put(
    j(v, "models/vanilla/v.dds"),
    make({ width: 256, height: 256, mips: 9, format: "BC1" }),
  );
  t.put(
    j(v, "portraits/hair/h_diffuse.dds"),
    make({ width: 256, height: 256, mips: 9, format: "BC3" }),
  );
}
// The fixture loads mods in the order 2, 1, 3; mod 2 has replace_path="common".
function library() {
  let t = fixture(),
    put = (id, rel, o) => t.put(j(t.content, id, ...rel.split("/")), make(o));
  vanillaGfx(t);
  fs.mkdirSync(j(t.user, "mod"), { recursive: true });
  put("2", "gfx/models/a/big_diffuse.dds", {
    width: 4096,
    height: 4096,
    mips: 13,
    format: "BC3",
  });
  put("1", "gfx/models/a/big_diffuse.dds", {
    width: 4096,
    height: 4096,
    mips: 13,
    format: "BC3",
  });
  put("1", "gfx/models/b/Shield_Diffuse.dds", {
    width: 4096,
    height: 2048,
    mips: 13,
    format: "BC3",
  });
  put("3", "gfx/models/b/small_diffuse.dds", {
    width: 1024,
    height: 1024,
    mips: 11,
    format: "BC3",
  });
  put("3", "gfx/portraits/hair/long_diffuse.dds", {
    width: 4096,
    height: 4096,
    mips: 13,
    format: "BC3",
  });
  put("3", "gfx/map/terrain/huge_diffuse.dds", {
    width: 8192,
    height: 8192,
    mips: 14,
    format: "BC1",
  });
  put("3", "gfx/models/c/raw.dds", {
    width: 4096,
    height: 4096,
    mips: 13,
    format: "A8R8G8B8",
  });
  put("3", "gfx/models/c/nomip_diffuse.dds", {
    width: 4096,
    height: 4096,
    format: "BC3",
  });
  put("3", "gfx/models/c/cube.dds", {
    width: 4096,
    height: 4096,
    mips: 13,
    format: "BC3",
    cube: true,
  });
  put("3", "gfx/models/c/odd_diffuse.dds", {
    width: 4096,
    height: 4096,
    mips: 13,
    format: "BC3",
    pad: 8,
  });
  put("1", "gfx/models/c/bc7_diffuse.dds", {
    width: 4096,
    height: 4096,
    mips: 13,
    format: "BC7",
    dx10: true,
  });
  return t;
}

test("plan: winners, tiers, savings and report-only reasons", async () => {
  let t = library(),
    s = await scan(t.g, t.db);
  let p = planner.plan(s),
    { items } = planner.analyse(s);
  let by = (x) => items.find((i) => i.path === x);
  let big = by("gfx/models/a/big_diffuse.dds");
  // Mod 1 loads after mod 2, so mod 1's copy wins and mod 2's costs nothing.
  assert.equal(s.mods[big.mod].name, "Kingdom 1");
  assert.equal(p.overridden.n, 1);
  assert.equal(big.at[2048].tier, "Safe");
  assert.equal(big.at[2048].save, 16777216);
  assert.equal(big.at[1024].save, 16777216 + 4194304);
  assert.equal(big.at[4096].tier, "None");
  assert.equal(
    by("gfx/models/b/shield_diffuse.dds").rel,
    "gfx/models/b/Shield_Diffuse.dds",
  );
  assert.equal(by("gfx/models/b/small_diffuse.dds").at[2048].tier, "None");
  assert.equal(
    by("gfx/portraits/hair/long_diffuse.dds").at[2048].category,
    "portraits",
  );
  assert.equal(by("gfx/map/terrain/huge_diffuse.dds").at[2048].tier, "Report");
  assert.equal(by("gfx/models/c/cube.dds").at[2048].tier, "Report");
  assert.match(by("gfx/models/c/odd_diffuse.dds").at[2048].reason, /padded/);
  assert.equal(by("gfx/models/c/nomip_diffuse.dds").at[2048].category, "mips");
  let raw = by("gfx/models/c/raw.dds").at[2048];
  assert.equal(raw.category, "compress");
  // Vanilla ships only BC1 for this role, so alpha must prove fully opaque.
  assert.equal(raw.target, "BC1");
  assert.equal(raw.opaqueOnly, true);
  assert.equal(by("gfx/models/c/bc7_diffuse.dds").at[2048].category, "unusual");
  assert.equal(p.summary[2048].safe, 16777216 + 8388608);
  assert.ok(p.vanilla.found);
  assert.deepEqual(Object.keys(p.vanilla.formats["models|diffuse"]), [
    "BC3:dx9",
  ]);
  assert.equal(p.top[0].path, "gfx/models/c/cube.dds"); // six faces
  // Choices: Safe is on by default; Assisted only with its switch.
  let hair = by("gfx/portraits/hair/long_diffuse.dds");
  let item = { ...hair.at[2048], modPath: hair.modPath };
  assert.equal(planner.chosen({ ...big.at[2048], modPath: big.modPath }), true);
  assert.equal(planner.chosen(item), false);
  assert.equal(planner.chosen(item, { categories: { portraits: true } }), true);
  assert.equal(
    planner.chosen(item, {
      categories: { portraits: true },
      mods: { [hair.modPath]: { assisted: false } },
    }),
    false,
  );
  assert.equal(
    planner.chosen(
      { ...big.at[2048], modPath: big.modPath },
      { mods: { [big.modPath]: { off: true } } },
    ),
    false,
  );
});

test("plan: replace_path hides earlier copies, duplicates are reported", async () => {
  let t = library(),
    tex = make({ width: 2048, height: 2048, mips: 12, format: "BC3" });
  // Mod 2 (first) ships a texture in a folder mod 3 replaces: it never loads.
  t.put(j(t.content, "2", "gfx/models/gone/x_diffuse.dds"), tex);
  t.put(
    j(t.content, "3", "descriptor.mod"),
    'name="Kingdom 3"\nremote_file_id="3"\nreplace_path="gfx/models/gone"\n',
  );
  // Identical content at two paths.
  t.put(j(t.content, "1", "gfx/models/d/one_diffuse.dds"), tex);
  t.put(j(t.content, "3", "gfx/models/d/two_diffuse.dds"), tex);
  let s = await scan(t.g, t.db),
    p = planner.plan(s);
  assert.equal(p.hidden, 1);
  assert.ok(
    !planner
      .analyse(s)
      .items.some((x) => x.path === "gfx/models/gone/x_diffuse.dds"),
  );
  assert.ok(
    p.duplicates.some((d) => d.copies.length === 2 && d.size === tex.length),
  );
});

test("planning 50,000 textures reads only headers and is quick", async () => {
  let t = fixture(),
    root = j(t.content, "3", "gfx", "models", "bulk"),
    head = make({
      width: 2048,
      height: 2048,
      mips: 12,
      format: "BC3",
    }).subarray(0, 128);
  fs.mkdirSync(root, { recursive: true });
  // Files are header-only (layout "short"), so the test writes 6 MB, not 270 GB.
  for (let n = 0; n < 50000; n++) {
    let d = j(root, String(n % 100));
    if (n < 100) fs.mkdirSync(d);
    fs.writeFileSync(j(d, n + "_diffuse.dds"), head);
  }
  // A minimal scan result: the plan only needs enabled mods in order.
  let s = {
      gameId: "1158310",
      mods: [{ name: "Bulk", path: j(t.content, "3"), enabled: true, pos: 1 }],
    },
    start = Date.now(),
    p = planner.plan(s);
  let ms = Date.now() - start;
  assert.equal(p.total.n, 50000);
  assert.ok(ms < 60000, "took " + ms + " ms");
  console.log("# planned 50,000 textures in " + ms + " ms");
});

// ---- Phase 2: build, manifest, status and removal ----
const lean = require("../core/textures");
const builder = require("../core/textures/build");
const manifest = require("../core/textures/manifest");
const crypto = require("crypto");
// SHA-256 of every file under a folder, by relative path.
function tree(root) {
  let out = {};
  for (let [f] of builder.walk(root))
    out[require("path").relative(root, f)] = crypto
      .createHash("sha256")
      .update(fs.readFileSync(f))
      .digest("hex");
  return out;
}
const SAFE = { cap: 2048, categories: {}, mods: {} };

test("build writes verified smaller copies and never touches sources", async () => {
  let t = library(),
    s = await scan(t.g, t.db),
    before = tree(t.content),
    game = tree(t.dir),
    dest = j(t.root, "out");
  fs.mkdirSync(dest);
  let p = planner.plan(s);
  for (let threads of [0, 2]) {
    let r = await lean.build(
      s,
      t.g,
      { parent: dest, settings: SAFE, orderHash: p.orderHash },
      () => {},
      { threads },
    );
    assert.equal(r.ok, true);
    assert.equal(r.files, 2);
    assert.equal(r.saved, 16777216 + 8388608);
    if (threads === 2)
      assert.equal(r.reused, 2, "second build reuses the first");
  }
  let out = j(dest, "ModScope-Lean-Textures");
  let big = fs.readFileSync(j(out, "gfx/models/a/big_diffuse.dds")),
    src = fs.readFileSync(j(t.content, "1", "gfx/models/a/big_diffuse.dds"));
  assert.equal(dds.parse(big).width, 2048);
  assert.ok(big.subarray(128).equals(src.subarray(128 + 4096 * 4096)));
  // Case is preserved.
  assert.ok(fs.existsSync(j(out, "gfx/models/b/Shield_Diffuse.dds")));
  let desc = fs.readFileSync(j(out, "descriptor.mod"), "utf8");
  assert.match(desc, /name="ModScope Lean Textures"/);
  assert.match(desc, /tags=\{\n\t"Graphics"\n\}/);
  let m = manifest.read(out);
  assert.equal(m.kind, "lean-textures");
  let e = m.files.find((f) => f.path === "gfx/models/a/big_diffuse.dds");
  assert.equal(e.op, "strip:1");
  assert.deepEqual(e.after, { w: 2048, h: 2048, mips: 12, format: "BC3" });
  assert.deepEqual(manifest.differences(out, m, { full: true }), []);
  // Nothing in the mods or the game changed; no staging folders are left.
  assert.deepEqual(tree(t.content), before);
  assert.deepEqual(tree(t.dir), game);
  assert.deepEqual(fs.readdirSync(dest), ["ModScope-Lean-Textures"]);
});

test("build creates a destination folder that does not exist yet", async () => {
  let t = library(),
    s = await scan(t.g, t.db),
    dest = j(t.root, "new", "mods");
  let r = await lean.build(
    s,
    t.g,
    { parent: dest, settings: SAFE, orderHash: planner.plan(s).orderHash },
    () => {},
    { threads: 0 },
  );
  assert.equal(r.ok, true);
  assert.deepEqual(fs.readdirSync(dest), ["ModScope-Lean-Textures"]);
});

test("build refuses unsafe destinations, changed order and foreign folders", async () => {
  let t = library(),
    s = await scan(t.g, t.db),
    p = planner.plan(s);
  const no = (parent, re, extra = {}) =>
    assert.rejects(
      lean.build(
        s,
        t.g,
        { parent, settings: SAFE, orderHash: p.orderHash, ...extra },
        () => {},
        { threads: 0 },
      ),
      re,
    );
  await no(j(t.content, "1"), /outside your mods/);
  await no(t.content, /outside your mods/);
  await no(j(t.dir, "game"), /outside your mods/);
  await no(t.user, /outside your mods/);
  let dest = j(t.root, "dest");
  fs.mkdirSync(j(dest, "ModScope-Lean-Textures"), { recursive: true });
  await no(dest, /not built by ModScope/);
  let other = j(t.root, "other");
  fs.mkdirSync(other);
  await no(other, /changed since you planned/, { orderHash: "x" });
  await no(other, /cap of/, { settings: { cap: 512 } });
  assert.deepEqual(fs.readdirSync(other), []);
});

test("status finds changed sources, lost winners and a lean mod that is not last", async () => {
  let t = library(),
    s = await scan(t.g, t.db),
    dest = j(t.root, "out");
  fs.mkdirSync(dest);
  let r = await lean.build(
    s,
    t.g,
    { parent: dest, settings: SAFE, register: true },
    () => {},
    { threads: 0 },
  );
  assert.equal(r.launcher, j(t.user, "mod", "ModScope-Lean-Textures.mod"));
  assert.match(
    fs.readFileSync(r.launcher, "utf8"),
    /path=".*ModScope-Lean-Textures"/,
  );
  let [x] = lean.status(s, [r.dir]);
  assert.equal(x.state, "Current", x.reasons.join("; "));
  // Enable the lean mod, but not last; mod 3 then ships one of its textures.
  t.put(
    j(t.user, "dlc_load.json"),
    JSON.stringify({
      enabled_mods: [
        "mod/ugc_2.mod",
        "mod/ugc_1.mod",
        "mod/ModScope-Lean-Textures.mod",
        "mod/ugc_3.mod",
      ],
    }),
  );
  t.put(
    j(t.content, "3", "gfx/models/a/big_diffuse.dds"),
    make({ width: 4096, height: 4096, mips: 13, format: "BC1" }),
  );
  let edited = j(t.content, "1", "gfx/models/b/Shield_Diffuse.dds"),
    buf = fs.readFileSync(edited);
  buf[200] ^= 1;
  fs.writeFileSync(edited, buf);
  let s2 = await scan(t.g, t.db);
  assert.ok(
    s2.mods.some(
      (m) => m.path && fs.existsSync(j(m.path, "modscope-lean.json")),
    ),
    "scan sees the lean mod",
  );
  [x] = lean.status(s2, [r.dir]);
  assert.equal(x.state, "Stale");
  assert.equal(x.installed, true);
  let all = x.reasons.join("\n");
  assert.match(all, /Shield_Diffuse\.dds: source changed/);
  assert.match(all, /big_diffuse\.dds: Kingdom 3 now wins/);
  assert.match(all, /not last in the load order: Kingdom 3/);
  // The plan ignores the lean mod's own files.
  assert.ok(!planner.analyse(s2).items.some((i) => i.modPath === r.dir));
});

test("rebuild works after the lean mod was registered, enabled and scanned", async () => {
  let t = library(),
    s = await scan(t.g, t.db),
    dest = j(t.root, "out");
  fs.mkdirSync(dest);
  let r = await lean.build(
    s,
    t.g,
    { parent: dest, settings: SAFE, register: true },
    () => {},
    { threads: 0 },
  );
  t.put(
    j(t.user, "dlc_load.json"),
    JSON.stringify({
      enabled_mods: [
        "mod/ugc_1.mod",
        "mod/ugc_2.mod",
        "mod/ugc_3.mod",
        "mod/ModScope-Lean-Textures.mod",
      ],
    }),
  );
  let s2 = await scan(t.g, t.db);
  assert.ok(
    s2.mods.some((m) => m.path && require("path").resolve(m.path) === r.dir),
    "scan sees the lean mod",
  );
  let r2 = await lean.build(
    s2,
    t.g,
    { parent: dest, settings: SAFE, register: true },
    () => {},
    { threads: 0 },
  );
  assert.equal(r2.ok, true);
  assert.equal(r2.dir, r.dir);
  // Writing inside the built folder itself is still refused.
  await assert.rejects(
    lean.build(s2, t.g, { parent: r.dir, settings: SAFE }, () => {}, {
      threads: 0,
    }),
    /outside your mods/,
  );
});

test("removal deletes only matching files and the launcher file", async () => {
  let t = library(),
    s = await scan(t.g, t.db),
    dest = j(t.root, "out");
  fs.mkdirSync(dest);
  let r = await lean.build(
    s,
    t.g,
    { parent: dest, settings: SAFE, register: true },
    () => {},
    { threads: 0 },
  );
  let shield = j(r.dir, "gfx/models/b/Shield_Diffuse.dds");
  let b = fs.readFileSync(shield);
  b[300] ^= 1;
  fs.writeFileSync(shield, b);
  fs.writeFileSync(j(r.dir, "notes.txt"), "mine");
  assert.equal(lean.status(s, [r.dir])[0].state, "Edited");
  let x = lean.remove(r.dir);
  assert.equal(x.kept.length, 2);
  assert.ok(fs.existsSync(shield));
  assert.ok(fs.existsSync(j(r.dir, "notes.txt")));
  assert.ok(!fs.existsSync(j(r.dir, "gfx/models/a/big_diffuse.dds")));
  assert.ok(!fs.existsSync(j(r.dir, "descriptor.mod")));
  assert.ok(!fs.existsSync(j(t.user, "mod", "ModScope-Lean-Textures.mod")));
  assert.ok(
    fs.existsSync(j(r.dir, "modscope-lean.json")),
    "manifest stays with what is left",
  );
  // A clean build removes completely.
  fs.rmSync(r.dir, { recursive: true });
  let r2 = await lean.build(
    s,
    t.g,
    { parent: dest, settings: SAFE },
    () => {},
    { threads: 0 },
  );
  assert.deepEqual(lean.remove(r2.dir).kept, []);
  assert.deepEqual(fs.readdirSync(dest), []);
});

test("leftovers of a cancelled build are cleaned; other folders are not", () => {
  let root = fs.mkdtempSync(j(require("os").tmpdir(), "lean-"));
  let staged = j(root, builder.STAGING + "abcd"),
    stranger = j(root, builder.STAGING + "beef");
  fs.mkdirSync(j(staged, "gfx"), { recursive: true });
  fs.writeFileSync(j(staged, builder.MARK), "x");
  fs.writeFileSync(j(staged, "gfx/a.dds"), "x");
  fs.mkdirSync(stranger);
  fs.writeFileSync(j(stranger, "keep.txt"), "x");
  assert.deepEqual(lean.cleanup(root), [staged]);
  assert.ok(fs.existsSync(j(stranger, "keep.txt")));
});

// ---- Phase 3: compression and missing mips through texconv ----
const encode = require("../core/textures/encode");
// A stand-in for texconv.exe: writes a full chain in the asked format, same size.
function fakeTexconv(dir) {
  let file = j(dir, "texconv-fake.js");
  fs.writeFileSync(
    file,
    "#!" +
      process.execPath +
      "\n" +
      "const fs=require('fs'),p=require('path'),dds=require(" +
      JSON.stringify(require.resolve("../core/textures/dds")) +
      ");\n" +
      "const a=process.argv.slice(2),f=a[a.indexOf('-f')+1],o=a[a.indexOf('-o')+1],input=a[a.length-1];\n" +
      "fs.appendFileSync(p.join(" +
      JSON.stringify(dir) +
      ",'calls.txt'),a.join(' ')+'\\n');\n" +
      "const i=dds.parse(fs.readFileSync(input));const dx10=a.includes('-dx10');\n" +
      "const fmt=dx10?f:f.replace(/_UNORM$/,'');\n" +
      "fs.writeFileSync(p.join(o,p.basename(input)),dds.make({width:i.width,height:i.height,mips:dds.fullChain(i.width,i.height),format:fmt,dx10}));\n",
  );
  fs.chmodSync(file, 0o755);
  return file;
}
function rgba(width, height, alpha) {
  return make({
    width,
    height,
    format: "A8R8G8B8",
    fill: (b) => {
      for (let i = 0; i < b.length; i += 4)
        b.writeUInt32LE(((alpha << 24) | 0x336699) >>> 0, i);
    },
  });
}

test("compression follows the format the game uses most for the role", () => {
  let t = {
    path: "gfx/models/x/a_properties.dds",
    area: "models",
    role: "properties",
    info: {
      w: 2048,
      h: 2048,
      mips: 1,
      full: false,
      format: "A8R8G8B8",
      kind: "2d",
      layout: "exact",
      gpu: 2048 * 2048 * 4,
      block: 0,
      bpp: 32,
      alpha: true,
      compressible: true,
    },
  };
  let vf = (formats) => ({
    found: true,
    formats: { "models|properties": formats },
  });
  assert.equal(
    planner.classify(t, 2048, vf({ "BC3:dx9": 90, "BC1:dx9": 3 })).target,
    "BC3",
  );
  let one = planner.classify(t, 2048, vf({ "BC3:dx9": 3, "BC1:dx9": 90 }));
  assert.equal(one.target, "BC1");
  assert.equal(one.opaqueOnly, true);
  assert.equal(one.fallback, "BC3");
});

test("alpha inspection picks BC1 only for fully opaque textures", () => {
  assert.equal(dds.opaque(rgba(8, 8, 255)), true);
  assert.equal(dds.opaque(rgba(8, 8, 128)), false);
  assert.equal(
    dds.opaque(make({ width: 8, height: 8, format: "X8R8G8B8" })),
    true,
  );
  assert.equal(encode.texconvFormat("BC3"), "BC3_UNORM");
  assert.equal(encode.texconvFormat("BC7_SRGB"), "BC7_SRGB");
});

test("compression and added mips go through texconv, then the cap", async () => {
  let t = library(),
    put = (rel, buf) => t.put(j(t.content, "3", ...rel.split("/")), buf);
  put("gfx/models/c/raw.dds", rgba(4096, 4096, 255)); // opaque: BC1
  put("gfx/models/c/glass.dds", rgba(2048, 2048, 100)); // transparent: BC3 fallback
  t.put(
    j(t.dir, "game/gfx/models/vanilla/v2.dds"),
    make({ width: 64, height: 64, mips: 7, format: "BC3" }),
  );
  // BC1 stays the role's most common format, so opaque textures become BC1.
  t.put(
    j(t.dir, "game/gfx/models/vanilla/v3.dds"),
    make({ width: 64, height: 64, mips: 7, format: "BC1" }),
  );
  let s = await scan(t.g, t.db),
    dest = j(t.root, "out"),
    tools = j(t.root, "tools");
  fs.mkdirSync(dest);
  fs.mkdirSync(tools);
  let settings = {
    cap: 2048,
    categories: { compress: true, mips: true },
    mods: {},
  };
  // Without texconv, the build refuses those options on this platform.
  await assert.rejects(
    lean.build(s, t.g, { parent: dest, settings }, () => {}, {}, tools),
    /Windows|texconv/,
  );
  let r = await lean.build(s, t.g, { parent: dest, settings }, () => {}, {
    threads: 0,
    texconv: { path: fakeTexconv(tools) },
  });
  let m = manifest.read(r.dir),
    by = (x) => m.files.find((f) => f.path === x);
  assert.equal(by("gfx/models/c/raw.dds").op, "compress:BC1+strip:1");
  assert.deepEqual(by("gfx/models/c/raw.dds").after, {
    w: 2048,
    h: 2048,
    mips: 12,
    format: "BC1",
  });
  assert.equal(by("gfx/models/c/glass.dds").op, "compress:BC3");
  assert.equal(by("gfx/models/c/nomip_diffuse.dds").op, "mips:BC3+strip:1");
  assert.equal(by("gfx/models/c/nomip_diffuse.dds").after.mips, 12);
  // Safe strips still happen alongside.
  assert.equal(by("gfx/models/a/big_diffuse.dds").op, "strip:1");
  let calls = fs.readFileSync(j(tools, "calls.txt"), "utf8");
  assert.match(calls, /-m 0 -f BC1_UNORM -dx9/);
  assert.ok(!/-srgb/.test(calls));
  // texconv never sees a mod folder.
  assert.ok(!calls.includes(t.content));
});

test("texconv setup: pinned hash, Windows only, own copy recorded", async () => {
  let data = fs.mkdtempSync(j(require("os").tmpdir(), "lean-data-"));
  await assert.rejects(encode.acquire(data, { platform: "linux" }), /Windows/);
  let bad = async () => ({
    ok: true,
    arrayBuffer: async () => new ArrayBuffer(8),
  });
  await assert.rejects(
    encode.acquire(data, { platform: "win32", fetcher: bad }),
    /pinned SHA-256/,
  );
  assert.equal(
    fs.existsSync(
      j(data, "tools", "texconv-" + encode.PINNED.version, "texconv.exe"),
    ),
    false,
  );
  let own = j(data, "texconv.exe");
  fs.writeFileSync(own, "MZ fake");
  let c = encode.useOwn(data, own, { platform: "win32" });
  assert.equal(c.pinnedMatch, false);
  assert.equal(encode.locate(data).path, own);
  fs.writeFileSync(own, "MZ swapped");
  assert.match(encode.locate(data).problem, /changed/);
  assert.equal(encode.status(data, "linux").ready, false);
});

// ---- Phase 4: launch measurement and settings trial ----
const measure = require("../core/textures/measure");
const trial = require("../core/textures/settings");

test("a measured launch ends after 60 s of idle CPU and keeps its peaks", () => {
  let s = new measure.Session({
      label: "baseline",
      startedBy: "direct",
      start: 0,
    }),
    t = 0,
    cpu = 0,
    done = false;
  const tick = (busy, commit) => {
    t += 2000;
    cpu += busy * 2e7; // busy cores × 2 s in 100 ns units
    return s.feed({ t, pid: 7, commit, ws: commit / 2, read: t * 1000, cpu });
  };
  assert.equal(s.feed({ t: 1000, none: true }), false);
  for (let i = 0; i < 100; i++) tick(4, 10e9 + i * 1e7); // loading: 200 s
  assert.equal(s.live().commitPeak, 10e9 + 99 * 1e7);
  for (let i = 0; i < 40 && !done; i++) done = tick(0.1, 12e9); // menu
  assert.ok(done);
  let r = s.result();
  assert.equal(r.ended, "idle");
  assert.equal(r.timeToIdle, 200);
  assert.equal(r.commitPeak, 12e9);
  assert.equal(r.read, t * 1000);
  // The game closing mid-load ends the run as exited.
  let c = new measure.Session({ start: 0, startedBy: "wait" });
  c.feed({ t: 2000, pid: 1, commit: 1, ws: 1, read: 1, cpu: 1 });
  assert.equal(c.feed({ t: 4000, none: true }), true);
  assert.equal(c.result().ended, "exited");
  assert.throws(() => measure.sample({ platform: "linux" }), /Windows/);
  let data = fs.mkdtempSync(j(require("os").tmpdir(), "lean-runs-"));
  measure.keep(data, r);
  assert.equal(measure.runs(data)[0].label, "baseline");
  assert.deepEqual(measure.drop(data, r.id), []);
});

const SETTINGS =
  '"Graphics"={\r\n\t"texture_quality"={\r\n\t\tversion=1\r\n\t\tvalue="high"\r\n\t}\r\n' +
  '\t"texture_streaming"={ version=0 enabled=yes }\r\n' +
  '\t"texture_streaming_cache"={ version=0 value=2048 }\r\n\t"shadow_quality"={ version=0 value="high" }\r\n}\r\n';

test("settings trial changes only the chosen values and can restore", () => {
  let root = fs.mkdtempSync(j(require("os").tmpdir(), "lean-set-")),
    user = j(root, "user"),
    data = j(root, "data"),
    s = { userDir: { path: user } },
    f = j(user, "pdx_settings.txt");
  fs.mkdirSync(user);
  fs.writeFileSync(f, SETTINGS);
  let r = trial.read(s);
  assert.deepEqual(r.values, {
    texture_quality: "high",
    texture_streaming: "yes",
    texture_streaming_cache: "2048",
  });
  const idle = { isRunning: () => false };
  assert.throws(
    () =>
      trial.apply(
        s,
        data,
        { base: r.sha, changes: { texture_quality: "medium" } },
        { isRunning: () => true },
      ),
    /Close/,
  );
  assert.throws(
    () =>
      trial.apply(
        s,
        data,
        { base: "x", changes: { texture_quality: "medium" } },
        idle,
      ),
    /changed since/,
  );
  assert.throws(
    () =>
      trial.apply(
        s,
        data,
        { base: r.sha, changes: { texture_quality: "ultra" } },
        idle,
      ),
    /Invalid/,
  );
  assert.throws(
    () =>
      trial.apply(
        s,
        data,
        { base: r.sha, changes: { texture_streaming_cache: "99999" } },
        idle,
      ),
    /whole number/,
  );
  let a = trial.apply(
    s,
    data,
    {
      base: r.sha,
      changes: {
        texture_quality: "medium",
        texture_streaming: "no",
        texture_streaming_cache: "1024",
      },
    },
    idle,
  );
  assert.equal(
    fs.readFileSync(f, "utf8"),
    SETTINGS.replace('value="high"', 'value="medium"')
      .replace("enabled=yes", "enabled=no")
      .replace("value=2048", "value=1024"),
  );
  assert.ok(
    fs
      .readFileSync(f, "utf8")
      .includes('"shadow_quality"={ version=0 value="high" }'),
  );
  let b = trial.backups(data);
  assert.equal(b.length, 1);
  trial.restore(s, data, { id: b[0].id, base: a.sha }, idle);
  assert.equal(fs.readFileSync(f, "utf8"), SETTINGS);
  assert.equal(trial.backups(data).length, 2, "restoring backs up first");
});

test("settings trial fails closed when tasklist fails and keeps a bounded backup count", () => {
  assert.equal(trial.running("linux"), false);
  if (process.platform !== "win32")
    assert.throws(() => {
      const cp = require("child_process"),
        real = cp.execFileSync;
      cp.execFileSync = () => {
        throw Error("tasklist missing");
      };
      try {
        // A fresh copy picks up the stub.
        delete require.cache[require.resolve("../core/textures/settings")];
        require("../core/textures/settings").running("win32");
      } finally {
        cp.execFileSync = real;
        delete require.cache[require.resolve("../core/textures/settings")];
      }
    }, /could not check/);
  let root = fs.mkdtempSync(j(require("os").tmpdir(), "lean-set-")),
    user = j(root, "user"),
    data = j(root, "data"),
    s = { userDir: { path: user } },
    idle = { isRunning: () => false };
  fs.mkdirSync(user);
  fs.writeFileSync(j(user, "pdx_settings.txt"), SETTINGS);
  for (let i = 0; i < trial.KEEP + 3; i++) {
    let r = trial.read(s);
    trial.apply(
      s,
      data,
      { base: r.sha, changes: { texture_streaming_cache: String(1024 + i) } },
      idle,
    );
  }
  assert.equal(trial.backups(data).length, trial.KEEP);
});

test("a build stopped mid-swap keeps the previous build; removal stays in its lane", async () => {
  let t = library(),
    s = await scan(t.g, t.db),
    dest = j(t.root, "out");
  fs.mkdirSync(dest);
  let r = await lean.build(
    s,
    t.g,
    { parent: dest, settings: SAFE, register: true },
    () => {},
    { threads: 0 },
  );
  const live = r.dir,
    before = tree(live);
  // Stopped after the old build was moved aside and before the new one took its
  // place: the old build comes back under its own name.
  let old = j(dest, ".ModScope-Lean-Textures.old-abcd"),
    staged = j(dest, builder.STAGING + "beef");
  fs.renameSync(live, old);
  fs.mkdirSync(staged);
  fs.writeFileSync(j(staged, builder.MARK), "x");
  let x = lean.cleanup(dest);
  assert.deepEqual([...x], [staged]);
  assert.equal(x.restored, live);
  assert.deepEqual(tree(live), before);
  assert.deepEqual(fs.readdirSync(dest), ["ModScope-Lean-Textures"]);
  // Stopped after the swap, before the mark was cleared: the mark goes, the
  // build stays current.
  fs.writeFileSync(j(live, builder.MARK), "x");
  assert.equal(lean.status(s, [live])[0].state, "Current");
  lean.cleanup(dest);
  assert.ok(!fs.existsSync(j(live, builder.MARK)));
  // A rebuild for a newer game version updates the registered .mod.
  let launcher = j(t.user, "mod", "ModScope-Lean-Textures.mod");
  assert.doesNotMatch(fs.readFileSync(launcher, "utf8"), /1\.20/);
  let r2 = await lean.build(
    { ...s, version: "1.20.0" },
    t.g,
    { parent: dest, settings: SAFE },
    () => {},
    { threads: 0 },
  );
  assert.equal(r2.ok, true);
  assert.match(
    fs.readFileSync(launcher, "utf8"),
    /supported_version="1\.20\.\*"/,
  );
  // A lean mod inside a Steam library is never removed by ModScope.
  let shared = j(t.lib, "workshop/content/1158310/999/ModScope-Lean-Textures");
  fs.cpSync(live, shared, { recursive: true });
  assert.throws(() => lean.remove(shared), /inside a Steam library/);
  assert.ok(fs.existsSync(j(shared, "modscope-lean.json")));
  // The launcher entry must be <user>/mod/ModScope-Lean-Textures.mod.
  let m = manifest.read(live),
    other = j(t.root, "notes.txt");
  fs.writeFileSync(other, "keep");
  m.launcher = {
    file: other,
    sha: require("../core/patch/util").hashFile(other),
  };
  manifest.write(live, m);
  let gone = lean.remove(live);
  assert.ok(fs.existsSync(other), "a foreign launcher path is never deleted");
  assert.ok(gone.kept.some((k) => k.startsWith(other)));
});
