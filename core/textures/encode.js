// Phase 3: compression and missing mips through Microsoft's texconv (DirectXTex,
// MIT licence). ModScope never encodes BC formats itself. texconv is downloaded
// only on the user's click, checked against a pinned SHA-256, and kept under the
// app's data folder; the user can point to their own copy instead. texconv only
// ever sees a private copy of the source in a temporary folder.
const fs = require("fs"),
  p = require("path"),
  os = require("os"),
  crypto = require("crypto"),
  { execFile } = require("child_process");
const dds = require("./dds");

const PINNED = {
  version: "may2026",
  url: "https://github.com/microsoft/DirectXTex/releases/download/may2026/texconv.exe",
  sha256: "dcfdec10244e02cf5037fba089c55fb7e1326b1c8181742d77d15fa5cb5eef06",
  home: "https://github.com/microsoft/DirectXTex/wiki/Texconv",
};
const LICENCE = `The MIT License (MIT)

Copyright (c) Microsoft Corporation.

Permission is hereby granted, free of charge, to any person obtaining a copy of this
software and associated documentation files (the "Software"), to deal in the Software
without restriction, including without limitation the rights to use, copy, modify,
merge, publish, distribute, sublicense, and/or sell copies of the Software, and to
permit persons to whom the Software is furnished to do so, subject to the following
conditions:

The above copyright notice and this permission notice shall be included in all copies
or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED,
INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A
PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT
HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF
CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE
OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
`;
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const supported = (platform = process.platform) => platform === "win32";
const CONFIG = (data) => p.join(data, "tools", "texconv.json");

// Where texconv is, if it was set up and still matches what was recorded.
function locate(data) {
  let c;
  try {
    c = JSON.parse(fs.readFileSync(CONFIG(data), "utf8"));
  } catch {
    return null;
  }
  try {
    if (sha(fs.readFileSync(c.path)) !== c.sha)
      return {
        ...c,
        problem: "texconv.exe changed since it was set up. Set it up again.",
      };
  } catch {
    return { ...c, problem: "texconv.exe is missing. Set it up again." };
  }
  return c;
}
function status(data, platform = process.platform) {
  let c = locate(data);
  return {
    platform,
    supported: supported(platform),
    ready: !!c && !c.problem && supported(platform),
    texconv: c,
    pinned: PINNED,
    licence: LICENCE,
  };
}
function save(data, c) {
  fs.mkdirSync(p.join(data, "tools"), { recursive: true });
  fs.writeFileSync(CONFIG(data), JSON.stringify(c, null, 2));
  return c;
}
// Download the pinned release asset. Refuses anything whose hash differs.
async function acquire(
  data,
  { fetcher = fetch, platform = process.platform } = {},
) {
  if (!supported(platform))
    throw Error("Compression needs Windows, where texconv runs.");
  let res = await fetcher(PINNED.url, { redirect: "follow" });
  if (!res.ok)
    throw Error(
      "Download failed (HTTP " +
        res.status +
        "). You can choose your own texconv.exe instead.",
    );
  let buf = Buffer.from(await res.arrayBuffer());
  if (sha(buf) !== PINNED.sha256)
    throw Error(
      "The downloaded texconv.exe does not match the pinned SHA-256, so it was discarded. You can choose your own texconv.exe instead.",
    );
  let dir = p.join(data, "tools", "texconv-" + PINNED.version),
    file = p.join(dir, "texconv.exe");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file + ".part", buf);
  fs.renameSync(file + ".part", file);
  fs.writeFileSync(p.join(dir, "LICENSE.txt"), LICENCE);
  return save(data, {
    path: file,
    sha: PINNED.sha256,
    version: PINNED.version,
    source: "download",
  });
}
// The user's own texconv.exe. Its hash is recorded so a swap is noticed.
function useOwn(data, file, { platform = process.platform } = {}) {
  if (!supported(platform))
    throw Error("Compression needs Windows, where texconv runs.");
  if (typeof file !== "string" || !/texconv[^\\/]*\.exe$/i.test(file))
    throw Error("Choose texconv.exe.");
  let st = fs.statSync(file);
  if (!st.isFile() || st.size > 64 * 1024 * 1024)
    throw Error("Not a texconv executable: " + file);
  return save(data, {
    path: file,
    sha: sha(fs.readFileSync(file)),
    version: "your copy",
    source: "user",
    pinnedMatch: sha(fs.readFileSync(file)) === PINNED.sha256,
  });
}
// texconv's name for a format ModScope reads.
function texconvFormat(name) {
  let m = String(name).match(/^(BC[1-7]H?)(?:_(UNORM|SRGB|UF16|SF16))?$/);
  if (!m) throw Error("texconv format unknown for " + name);
  return m[1] + "_" + (m[2] || "UNORM");
}
// Each running texconv is reported up to desktop.js, which kills it if the job is
// cancelled or the app quits: ending a worker thread does not end its children.
function report(pid, live) {
  try {
    require("worker_threads").parentPort?.postMessage({ child: pid, live });
  } catch {}
}
function run(exe, args, timeout = 180000) {
  let child;
  return new Promise((resolve, reject) => {
    child = execFile(
      exe,
      args,
      { timeout, windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
      (e, out, err) =>
        e
          ? reject(
              Error(
                "texconv failed: " +
                  (String(err || out)
                    .trim()
                    .split(/\r?\n/)
                    .pop() || e.message),
              ),
            )
          : resolve(out),
    );
    if (child?.pid) report(child.pid, true);
  }).finally(() => child?.pid && report(child.pid, false));
}
// Returns an encode(task, srcBuffer, parsedHeader) for ops.run.
function encoder({ path: exe }) {
  return async (t, src, before) => {
    let tmp = fs.mkdtempSync(p.join(os.tmpdir(), "modscope-texconv-"));
    try {
      let inDir = p.join(tmp, "in"),
        outDir = p.join(tmp, "out"),
        input = p.join(inDir, "texture.dds");
      fs.mkdirSync(inDir);
      fs.mkdirSync(outDir);
      fs.writeFileSync(input, src);
      let target, legacy, op;
      if (t.kind === "compress") {
        target = t.target;
        if (t.opaqueOnly && !dds.opaque(src)) {
          if (!t.fallback)
            throw Error(
              "Has transparency and the game ships no BC3 for this role",
            );
          target = t.fallback;
        }
        legacy = !t.dx10;
        op = "compress:" + target;
      } else {
        // Missing mips: same format and same header kind as the source.
        target = before.fmt.bc + (before.fmt.srgb ? "_SRGB" : "");
        legacy = !before.fmt.dx10;
        op = "mips:" + before.fmt.bc;
      }
      let fmt = texconvFormat(target);
      if (legacy && !/^BC[1-5]_UNORM$/.test(fmt))
        throw Error(fmt + " needs a DX10 header");
      await run(exe, [
        "-nologo",
        "-y",
        "-m",
        "0",
        "-f",
        fmt,
        legacy ? "-dx9" : "-dx10",
        "-o",
        outDir,
        input,
      ]);
      let made = fs.readFileSync(p.join(outDir, "texture.dds")),
        info = dds.parse(made);
      let want = legacy ? target.replace(/_UNORM$/, "") : fmt;
      if (info.format !== want)
        throw Error("texconv wrote " + info.format + ", expected " + want);
      if (info.width !== before.width || info.height !== before.height)
        throw Error("texconv changed the size");
      if (info.layout !== "exact" || info.kind !== "2d" || !info.full)
        throw Error("texconv output is not a full 2D mip chain");
      let out = t.k ? dds.strip(made, t.k, { floor: t.floor }) : made;
      return { out, op: op + (t.k ? "+strip:" + t.k : "") };
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  };
}
module.exports = {
  PINNED,
  LICENCE,
  status,
  acquire,
  useOwn,
  locate,
  encoder,
  texconvFormat,
  supported,
};
