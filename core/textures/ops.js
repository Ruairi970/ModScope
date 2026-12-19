// One texture job: read the source, make the smaller copy, write it to a
// temporary name inside the staging folder, verify, then rename. Runs inside a
// pool worker (pool.js) or inline. Sources are only ever read.
const fs = require("fs"),
  p = require("path"),
  crypto = require("crypto");
const dds = require("./dds");

const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const MAX = 1024 * 1024 * 1024;
const shape = (i) => ({
  w: i.width,
  h: i.height,
  mips: i.mips,
  format: i.format,
});

function readSource(t) {
  let st = fs.statSync(t.src);
  if (st.size > MAX) throw Error("Texture too large to process: " + t.rel);
  if (st.size !== t.size || Math.round(st.mtimeMs) !== Math.round(t.mtime))
    throw Error("Source changed during the build: " + t.rel + ". Plan again.");
  return fs.readFileSync(t.src);
}
// Write bytes to dest via a temporary file, read back and compare.
function place(dest, out) {
  fs.mkdirSync(p.dirname(dest), { recursive: true });
  let tmp = dest + ".part";
  fs.rmSync(tmp, { force: true });
  let fd = fs.openSync(tmp, "wx");
  try {
    fs.writeSync(fd, out);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  let back = fs.readFileSync(tmp);
  if (!back.equals(out)) {
    fs.rmSync(tmp, { force: true });
    throw Error("Written file does not read back: " + dest);
  }
  fs.renameSync(tmp, dest);
  return Math.round(fs.statSync(dest).mtimeMs);
}
// Verify an output against the plan: dimensions, format, exact layout.
function verify(out, want) {
  let i = dds.parse(out);
  if (i.layout !== "exact") throw Error("Output layout is " + i.layout);
  if (i.kind !== "2d") throw Error("Output is not 2D");
  if (want.w && (i.width !== want.w || i.height !== want.h))
    throw Error("Output size " + i.width + "×" + i.height + " not as planned");
  if (want.format && i.format !== want.format)
    throw Error(
      "Output format " + i.format + " not as planned (" + want.format + ")",
    );
  return i;
}
async function run(t, { encode } = {}) {
  let src = readSource(t),
    before = dds.parse(src),
    sourceSha = sha(src),
    out,
    op;
  if (t.kind === "strip") {
    out = dds.strip(src, t.k, { floor: t.floor });
    op = "strip:" + t.k;
  } else if (t.kind === "compress" || t.kind === "mips") {
    if (!encode) throw Error("texconv is not available");
    let r = await encode(t, src, before);
    out = r.out;
    op = r.op;
  } else throw Error("Unknown texture job " + t.kind);
  let after = verify(out, {
    w: Math.max(1, before.width >> t.k),
    h: Math.max(1, before.height >> t.k),
    format: t.kind === "strip" ? before.format : null,
  });
  let outMtime = place(t.dest, out);
  return {
    path: t.rel,
    sourceMod: t.modPath,
    sourcePath: t.src,
    sourceSha,
    sourceBytes: src.length,
    sourceMtime: Math.round(t.mtime),
    op,
    outSha: sha(out),
    outBytes: out.length,
    outMtime,
    gpuBefore: before.gpu,
    gpuAfter: after.gpu,
    before: shape(before),
    after: shape(after),
  };
}
module.exports = { run, place, verify, sha, readSource };
