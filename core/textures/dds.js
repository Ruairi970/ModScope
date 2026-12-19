// DDS header parsing, size maths and byte-exact mip stripping. Pure JS, no
// dependencies. Nothing here touches the file system: callers pass buffers.
// Header layout: https://learn.microsoft.com/windows/win32/direct3ddds/dds-header
const MAGIC = 0x20534444; // "DDS "
const HEADER = 128,
  DX10 = 20;
const DDSD_MIPMAPCOUNT = 0x20000,
  DDPF_ALPHAPIXELS = 0x1,
  DDPF_ALPHA = 0x2,
  DDPF_FOURCC = 0x4,
  DDPF_RGB = 0x40,
  DDPF_LUMINANCE = 0x20000,
  CAPS2_CUBEMAP = 0x200,
  CAPS2_VOLUME = 0x200000,
  DX10_CUBE = 0x4;

// Block formats: bytes per 4x4 block.
const BLOCK = { BC1: 8, BC2: 16, BC3: 16, BC4: 8, BC5: 16, BC6H: 16, BC7: 16 };
const FOURCC = {
  DXT1: "BC1",
  DXT2: "BC2",
  DXT3: "BC2",
  DXT4: "BC3",
  DXT5: "BC3",
  ATI1: "BC4",
  BC4U: "BC4",
  BC4S: "BC4",
  ATI2: "BC5",
  BC5U: "BC5",
  BC5S: "BC5",
};
// Legacy D3DFMT codes stored as a number in the FourCC field.
const D3DFMT = {
  36: ["A16B16G16R16", 64],
  110: ["Q16W16V16U16", 64],
  111: ["R16F", 16],
  112: ["G16R16F", 32],
  113: ["A16B16G16R16F", 64],
  114: ["R32F", 32],
  115: ["G32R32F", 64],
  116: ["A32B32G32R32F", 128],
};
// DXGI formats: [name, bits per pixel] or [BCn] for block formats.
const DXGI = {
  2: ["R32G32B32A32_FLOAT", 128],
  10: ["R16G16B16A16_FLOAT", 64],
  11: ["R16G16B16A16_UNORM", 64],
  24: ["R10G10B10A2_UNORM", 32],
  28: ["R8G8B8A8_UNORM", 32],
  29: ["R8G8B8A8_UNORM_SRGB", 32],
  34: ["R16G16_FLOAT", 32],
  35: ["R16G16_UNORM", 32],
  41: ["R32_FLOAT", 32],
  49: ["R8G8_UNORM", 16],
  54: ["R16_FLOAT", 16],
  56: ["R16_UNORM", 16],
  61: ["R8_UNORM", 8],
  65: ["A8_UNORM", 8],
  85: ["B5G6R5_UNORM", 16],
  86: ["B5G5R5A1_UNORM", 16],
  87: ["B8G8R8A8_UNORM", 32],
  88: ["B8G8R8X8_UNORM", 32],
  91: ["B8G8R8A8_UNORM_SRGB", 32],
  93: ["B8G8R8X8_UNORM_SRGB", 32],
  115: ["B4G4R4A4_UNORM", 16],
};
for (let [base, n] of [
  ["BC1", 70],
  ["BC2", 73],
  ["BC3", 76],
  ["BC4", 79],
  ["BC5", 82],
  ["BC6H", 94],
  ["BC7", 97],
]) {
  DXGI[n] = [base + "_TYPELESS", 0, base];
  DXGI[n + 1] = [base + (base === "BC6H" ? "_UF16" : "_UNORM"), 0, base];
  DXGI[n + 2] = [base + (base === "BC6H" ? "_SF16" : "_SRGB"), 0, base];
}
// Names for legacy uncompressed layouts, by bit count and R/G/B/A masks.
const MASKS = [
  [32, 0xff0000, 0xff00, 0xff, 0xff000000, "A8R8G8B8"],
  [32, 0xff0000, 0xff00, 0xff, 0, "X8R8G8B8"],
  [32, 0xff, 0xff00, 0xff0000, 0xff000000, "A8B8G8R8"],
  [32, 0xff, 0xff00, 0xff0000, 0, "X8B8G8R8"],
  [32, 0x3ff00000, 0xffc00, 0x3ff, 0xc0000000, "A2R10G10B10"],
  [32, 0x3ff, 0xffc00, 0x3ff00000, 0xc0000000, "A2B10G10R10"],
  [32, 0xffff, 0xffff0000, 0, 0, "G16R16"],
  [24, 0xff0000, 0xff00, 0xff, 0, "R8G8B8"],
  [16, 0xf800, 0x7e0, 0x1f, 0, "R5G6B5"],
  [16, 0x7c00, 0x3e0, 0x1f, 0x8000, "A1R5G5B5"],
  [16, 0x7c00, 0x3e0, 0x1f, 0, "X1R5G5B5"],
  [16, 0xf00, 0xf0, 0xf, 0xf000, "A4R4G4B4"],
];

const u32 = (b, o) => b.readUInt32LE(o);
const fourcc = (n) =>
  String.fromCharCode(n & 255, (n >> 8) & 255, (n >> 16) & 255, n >>> 24);

// Bytes of one mip level.
function levelSize(f, w, h) {
  if (f.block)
    return (
      Math.max(1, Math.ceil(w / 4)) * Math.max(1, Math.ceil(h / 4)) * f.block
    );
  return Math.ceil((w * f.bpp) / 8) * h;
}
// What a file says about its pixel format. Returns { name, block?, bpp?, bc?,
// srgb, alpha, dx10, dxgi?, uncompressed, compressible } or { name: "unknown" }.
function format(b) {
  let flags = u32(b, 80),
    cc = u32(b, 84),
    bits = u32(b, 88),
    r = u32(b, 92),
    g = u32(b, 96),
    bl = u32(b, 100),
    a = u32(b, 104);
  if (flags & DDPF_FOURCC) {
    let s = fourcc(cc);
    if (s === "DX10") {
      if (b.length < HEADER + DX10) return { name: "unknown", dx10: true };
      let id = u32(b, 128),
        x = DXGI[id];
      if (!x) return { name: "DXGI_" + id, dx10: true, dxgi: id };
      if (x[2])
        return {
          name: x[0],
          bc: x[2],
          block: BLOCK[x[2]],
          srgb: x[0].endsWith("_SRGB"),
          dx10: true,
          dxgi: id,
        };
      return {
        name: x[0],
        bpp: x[1],
        srgb: x[0].endsWith("_SRGB"),
        alpha: /A8|A2|A1|A4/.test(x[0]) && !/X8/.test(x[0]),
        dx10: true,
        dxgi: id,
        uncompressed: true,
        compressible: /^(R8G8B8A8|B8G8R8A8|B8G8R8X8)_UNORM/.test(x[0]),
      };
    }
    if (FOURCC[s]) {
      let bc = FOURCC[s];
      return { name: bc, bc, block: BLOCK[bc], srgb: false, dx10: false };
    }
    if (D3DFMT[cc])
      return {
        name: D3DFMT[cc][0],
        bpp: D3DFMT[cc][1],
        dx10: false,
        uncompressed: true,
      };
    return { name: "FOURCC_" + s.replace(/[^\x20-\x7e]/g, "?"), dx10: false };
  }
  if (!bits || bits % 8 || bits > 128) return { name: "unknown", dx10: false };
  let alpha = !!(flags & DDPF_ALPHAPIXELS) && a !== 0;
  let name;
  if (flags & DDPF_RGB) {
    let hit = MASKS.find(
      (m) =>
        m[0] === bits &&
        m[1] === r &&
        m[2] === g &&
        m[3] === bl &&
        (alpha ? m[4] === a : m[4] === 0),
    );
    name = hit ? hit[5] : "RGB" + bits;
  } else if (flags & DDPF_LUMINANCE)
    name =
      bits === 16 ? (alpha ? "A8L8" : "L16") : bits === 8 ? "L8" : "L" + bits;
  else if (flags & DDPF_ALPHA) name = "A" + bits;
  else name = "RGB" + bits;
  return {
    name,
    bpp: bits,
    srgb: false,
    alpha,
    dx10: false,
    uncompressed: true,
    masks: [r, g, bl, a],
    compressible: /^(A8R8G8B8|X8R8G8B8|A8B8G8R8|X8B8G8R8|R8G8B8)$/.test(name),
  };
}
const fullChain = (w, h) => Math.floor(Math.log2(Math.max(w, h, 1))) + 1;

// Parse a header. `buf` needs at least 148 bytes (128 + DX10); `length` is the
// real file size when only the header was read. Throws on a file that is not DDS.
function parse(buf, length = buf.length) {
  if (buf.length < HEADER || u32(buf, 0) !== MAGIC || u32(buf, 4) !== 124)
    throw Error("Not a DDS file");
  let h = u32(buf, 12),
    w = u32(buf, 16),
    flags = u32(buf, 8),
    depth = u32(buf, 24) || 1,
    mips = flags & DDSD_MIPMAPCOUNT ? u32(buf, 28) || 1 : 1,
    caps2 = u32(buf, 112);
  if (!w || !h || w > 65536 || h > 65536) throw Error("Invalid DDS size");
  let f = format(buf),
    head = HEADER + (f.dx10 ? DX10 : 0),
    kind = "2d",
    faces = 1,
    array = 1;
  if (f.dx10 && buf.length >= HEADER + DX10) {
    let dim = u32(buf, 132),
      misc = u32(buf, 136);
    array = u32(buf, 140) || 1;
    if (dim === 4) kind = "volume";
    else if (misc & DX10_CUBE) {
      kind = "cubemap";
      faces = 6;
    } else if (dim !== 3) kind = dim === 2 ? "1d" : "unknown";
    if (array > 1 && kind === "2d") kind = "array";
  } else if (caps2 & CAPS2_CUBEMAP) {
    kind = "cubemap";
    faces =
      [10, 11, 12, 13, 14, 15].filter((b) => caps2 & (1 << b)).length || 6;
  } else if (caps2 & CAPS2_VOLUME && depth > 1) kind = "volume";
  if (kind !== "volume") depth = 1;
  let known = !!(f.block || f.bpp),
    levels = [],
    gpu = 0;
  mips = Math.min(mips, 32);
  if (known)
    for (let i = 0; i < mips; i++) {
      let lw = Math.max(1, w >> i),
        lh = Math.max(1, h >> i),
        ld = Math.max(1, depth >> i),
        bytes = levelSize(f, lw, lh) * ld;
      levels.push({ w: lw, h: lh, bytes });
      gpu += bytes;
    }
  gpu *= faces * array;
  let expected = known ? head + gpu : null;
  return {
    width: w,
    height: h,
    depth,
    mips,
    full: mips >= fullChain(w, h),
    format: f.name,
    fmt: f,
    kind,
    faces,
    array,
    header: head,
    levels,
    gpu: known ? gpu : null,
    expected,
    length,
    layout: !known
      ? "unknown"
      : length === expected
        ? "exact"
        : length > expected
          ? "padded"
          : "short",
  };
}
// Smallest k so that the largest side is at most `cap` after removing k levels.
function levelsAbove(info, cap) {
  let k = 0;
  while (Math.max(info.width >> k, info.height >> k) > cap) k++;
  return k;
}
// Why stripping k levels is not allowed, or "" when it is.
function refuse(info, k, floor = 256) {
  if (info.layout !== "exact") return "Layout is " + info.layout;
  if (info.kind !== "2d") return "Not a 2D texture (" + info.kind + ")";
  if (!(k >= 1)) return "Nothing to remove";
  if (info.mips <= k) return "Not enough mip levels";
  let w = Math.max(1, info.width >> k),
    h = Math.max(1, info.height >> k);
  if (Math.max(w, h) < floor) return "Result would be under " + floor + " px";
  if (info.fmt.block && (w % 4 || h % 4))
    return "Compressed size would not be a multiple of 4";
  return "";
}
// A new buffer with the top k mip levels removed. Every header byte except
// height, width, pitchOrLinearSize and mipMapCount is copied unchanged.
function strip(buf, k, { floor = 256 } = {}) {
  let info = parse(buf),
    why = refuse(info, k, floor);
  if (why) throw Error("Cannot strip: " + why);
  let skip = info.levels.slice(0, k).reduce((n, l) => n + l.bytes, 0),
    from = info.header + skip,
    out = Buffer.alloc(info.header + (buf.length - from));
  buf.copy(out, 0, 0, info.header);
  buf.copy(out, info.header, from);
  let top = info.levels[k];
  out.writeUInt32LE(top.h, 12);
  out.writeUInt32LE(top.w, 16);
  out.writeUInt32LE(
    info.fmt.block ? top.bytes : Math.ceil((top.w * info.fmt.bpp) / 8),
    20,
  );
  out.writeUInt32LE(info.mips - k, 28);
  // Verify: the output parses as planned and its data is the source slice.
  let back = parse(out);
  if (
    back.layout !== "exact" ||
    back.width !== top.w ||
    back.height !== top.h ||
    back.mips !== info.mips - k ||
    back.format !== info.format ||
    !out.subarray(back.header).equals(buf.subarray(from))
  )
    throw Error("Strip verification failed");
  return out;
}
// True when every pixel of level 0 has full alpha (or the format has none).
// Only for 32-bit uncompressed layouts with an 8-bit alpha channel.
function opaque(buf) {
  let info = parse(buf),
    f = info.fmt;
  if (!f.uncompressed) throw Error("Only uncompressed textures");
  if (!f.alpha) return true;
  let mask = f.masks ? f.masks[3] : 0xff000000;
  if (f.bpp !== 32 || (mask !== 0xff000000 && mask !== 0xff))
    throw Error("Alpha layout not supported: " + f.name);
  // DX10 RGBA/BGRA keep alpha in the top byte; legacy masks say where it is.
  let shift = mask === 0xff ? 0 : 3,
    end = info.header + info.levels[0].bytes;
  for (let o = info.header + shift; o < end; o += 4)
    if (buf[o] !== 255) return false;
  return true;
}
// Build a DDS file in memory (used by tests and by nothing that writes mods).
function make({
  width,
  height,
  mips = 1,
  format = "BC3",
  dx10 = false,
  cube = false,
  array = 1,
  volume = 0,
  pad = 0,
  cut = 0,
  fill,
}) {
  let head = Buffer.alloc(HEADER + (dx10 ? DX10 : 0));
  head.writeUInt32LE(MAGIC, 0);
  head.writeUInt32LE(124, 4);
  head.writeUInt32LE(0x1007 | (mips > 1 ? DDSD_MIPMAPCOUNT : 0), 8);
  head.writeUInt32LE(height, 12);
  head.writeUInt32LE(width, 16);
  head.writeUInt32LE(volume || 0, 24);
  head.writeUInt32LE(mips > 1 ? mips : 0, 28);
  head.writeUInt32LE(32, 76);
  let legacy = {
    BC1: "DXT1",
    BC2: "DXT3",
    BC3: "DXT5",
    BC4: "ATI1",
    BC5: "ATI2",
  }[format];
  let unc = MASKS.find((m) => m[5] === format);
  if (dx10) {
    head.writeUInt32LE(DDPF_FOURCC, 80);
    head.write("DX10", 84, "latin1");
    let id = Number(
      Object.entries(DXGI).find(
        ([, x]) =>
          x[0] === format || (x[2] === format && x[0].endsWith("_UNORM")),
      )?.[0],
    );
    if (!id) throw Error("Unknown test format " + format);
    head.writeUInt32LE(id, 128);
    head.writeUInt32LE(volume ? 4 : 3, 132);
    head.writeUInt32LE(cube ? DX10_CUBE : 0, 136);
    head.writeUInt32LE(array, 140);
  } else if (legacy) {
    head.writeUInt32LE(DDPF_FOURCC, 80);
    head.write(legacy, 84, "latin1");
  } else if (unc) {
    head.writeUInt32LE(DDPF_RGB | (unc[4] ? DDPF_ALPHAPIXELS : 0), 80);
    head.writeUInt32LE(unc[0], 88);
    for (let i = 0; i < 4; i++)
      head.writeUInt32LE(unc[i + 1] >>> 0, 92 + i * 4);
  } else throw Error("Unknown test format " + format);
  head.writeUInt32LE(0x1000 | (mips > 1 ? 0x400008 : 0) | (cube ? 8 : 0), 108);
  if (cube && !dx10) head.writeUInt32LE(CAPS2_CUBEMAP | 0xfc00, 112);
  if (volume && !dx10) head.writeUInt32LE(CAPS2_VOLUME, 112);
  let info = parse(head, 0),
    body = Buffer.alloc(Math.max(0, info.gpu + pad - cut));
  if (fill) fill(body, info);
  else for (let i = 0; i < body.length; i++) body[i] = (i * 31 + 7) & 255;
  let f = info.fmt;
  head.writeUInt32LE(
    f.block ? info.levels[0].bytes : Math.ceil((width * f.bpp) / 8),
    20,
  );
  return Buffer.concat([head, body]);
}
const ROLES = ["diffuse", "normal", "properties", "specular", "unique", "mask"];
// Role from the file-name suffix, area from the folder.
function role(path) {
  let base = String(path)
    .toLowerCase()
    .replace(/^.*\//, "")
    .replace(/\.dds$/, "");
  return ROLES.find((r) => base.endsWith("_" + r)) || "other";
}
function area(path) {
  let x = String(path).toLowerCase();
  for (let a of [
    "models",
    "portraits",
    "map",
    "interface",
    "coat_of_arms",
    "fx",
  ])
    if (x.startsWith("gfx/" + a + "/")) return a;
  return "other";
}
module.exports = {
  HEADER,
  DX10,
  BLOCK,
  DXGI,
  parse,
  format,
  levelSize,
  levelsAbove,
  refuse,
  strip,
  opaque,
  make,
  role,
  area,
  fullChain,
};
