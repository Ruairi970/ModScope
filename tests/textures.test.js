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
