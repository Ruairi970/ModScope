const fs = require("fs"),
  p = require("path"),
  { files, fingerprint } = require("./scan"),
  { read } = require("./discovery"),
  { tracker } = require("./estimate"),
  crypto = require("crypto");
function inside(root, rel) {
  if (
    !rel ||
    rel.includes(":") ||
    rel.includes("\\") ||
    rel.split("/").some((x) => ["", ".", ".."].includes(x) || /[. ]$/.test(x))
  )
    throw Error("Unsafe path " + rel);
  return p.join(root, ...rel.split("/"));
}
function backup(mods, parent, progress) {
  let root = fs.realpathSync(parent);
  for (let m of mods) {
    let dir = fs.realpathSync(m.path);
    if (
      !p.relative(dir, root).startsWith(".." + p.sep) &&
      !p.isAbsolute(p.relative(dir, root))
    )
      throw Error("Choose a destination outside all source folders.");
  }
  let dir = fs.mkdtempSync(p.join(root, "ModScope-Archive-"));
  try {
    return archive(mods, dir, progress);
  } catch (e) {
    // Never leave a partial archive that looks like a usable backup.
    fs.rmSync(dir, { recursive: true, force: true });
    throw e;
  }
}
function archive(mods, dir, progress) {
  let data = [],
    errors = [];
  // Copying and verifying costs about one 4 KiB block per file plus its bytes.
  const cost = (size) => 4096 + size,
    report = tracker(
      mods.reduce((n, m) => n + cost(m.size || 0) + 4096 * (m.count || 0), 0),
      progress,
    );
  let done = 0;
  for (let [i, m] of mods.entries()) {
    let digest = crypto.createHash("sha256");
    for (let [file, stat] of files(m.path, errors)) {
      let rel = m.plugin
        ? p.basename(file)
        : p.relative(m.path, file).split(p.sep).join("/");
      let h = fingerprint(file),
        dest = p.join(dir, h);
      if (!fs.existsSync(dest)) {
        fs.copyFileSync(file, dest, fs.constants.COPYFILE_EXCL);
        if (fingerprint(dest) !== h) throw Error("Backup verification failed");
      }
      digest.update(JSON.stringify([rel.toLowerCase(), h]));
      data.push({ rel: i + "/" + rel, h });
      done += cost(stat.size);
      report(
        done,
        { name: "Archiving", count: data.length },
        data.length === 1,
      );
    }
    if (errors.length || digest.digest("hex") !== m.digest)
      throw Error("Incomplete or changed source. Rescan before archiving.");
  }
  let t = JSON.stringify({ names: mods.map((m) => m.name), data });
  if (Buffer.byteLength(t) > 67108864) throw Error("Manifest exceeds 64 MiB");
  fs.writeFileSync(p.join(dir, "manifest.json"), t, { flag: "wx" });
  return dir;
}
function restore(source, parent, progress) {
  let { data, names } = JSON.parse(
    read(p.join(source, "manifest.json"), 67108864),
  );
  let dir = fs.mkdtempSync(p.join(parent, "ModScope-Recovered-")),
    count = 0;
  const report = tracker(data.length, progress);
  for (let { rel, h } of data) {
    if (!/^\d+\//.test(rel) || !/^[0-9a-f]{64}$/.test(h))
      throw Error("Invalid manifest");
    let from = p.join(source, h),
      to = inside(dir, rel);
    if (!fs.lstatSync(from).isFile()) throw Error("Invalid source");
    fs.mkdirSync(p.dirname(to), { recursive: true });
    fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL);
    if (fingerprint(to) !== h)
      throw Error("Corrupt backup. Discard this incomplete recovery.");
    ++count;
    report(count, { name: "Recovering", count }, count === 1);
  }
  fs.writeFileSync(
    p.join(dir, "folders.json"),
    JSON.stringify(names, null, 2),
    { flag: "wx" },
  );
  return dir;
}
module.exports = { backup, restore };
