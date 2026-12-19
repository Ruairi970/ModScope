// Read-only file inventory for the Optimise report. Only lstat, readdir and read are
// used: nothing here opens a file for writing, so a mod folder can never change.
const fs = require("fs"),
  p = require("path"),
  crypto = require("crypto");

const lower = (x) =>
  String(x ?? "")
    .replaceAll("\\", "/")
    .toLowerCase();

// Files the game reads as mod metadata, not content. They never count towards
// "every file is overridden" or "identical mod" decisions.
const META =
  /^(?:descriptor\.mod|thumbnail\.(?:png|jpg)|about\/.*|mod\.info|submodule\.xml|[^/]*\.xcommod|modscope-patch\.json)$/;

const LIMITS = { files: 100000, depth: 80, total: 1000000 };

// Returns { files: [{ path, abs, size }], bytes, partial, errors }.
function inventory(root, budget = { files: LIMITS.total }) {
  const out = { files: [], bytes: 0, partial: false, errors: [] };
  function visit(dir, depth) {
    if (depth > LIMITS.depth) {
      out.partial = true;
      return;
    }
    let names;
    try {
      names = fs.readdirSync(dir).sort();
    } catch (e) {
      out.partial = true;
      out.errors.push(e.message);
      return;
    }
    for (const name of names) {
      if (out.files.length >= LIMITS.files || budget.files <= 0) {
        out.partial = true;
        return;
      }
      const abs = p.join(dir, name);
      let s;
      try {
        s = fs.lstatSync(abs);
      } catch (e) {
        out.partial = true;
        out.errors.push(e.message);
        continue;
      }
      if (s.isSymbolicLink()) continue;
      if (s.isDirectory()) visit(abs, depth + 1);
      else if (s.isFile()) {
        const path = lower(p.relative(root, abs));
        if (META.test(path)) continue;
        out.files.push({ path, abs, size: s.size });
        out.bytes += s.size;
        budget.files--;
      }
    }
  }
  visit(root, 0);
  return out;
}

// The scan's hash cache in index.db: hashes(path, stamp, h), where path is the
// absolute file path and stamp is size|mtimeMs|ctimeMs|ino (core/scan.js). The
// optimise worker case points this at the database before a report, so files the
// scan already hashed are not read again. Only this table is read or written.
let storeFile = null;
function useStore(file) {
  storeFile = file || null;
}
function cache() {
  if (!storeFile || !fs.existsSync(storeFile)) return null;
  try {
    const { DatabaseSync } = require("node:sqlite"),
      db = new DatabaseSync(storeFile);
    db.exec(
      "CREATE TABLE IF NOT EXISTS hashes(path TEXT PRIMARY KEY,stamp TEXT,h TEXT)",
    );
    const get = db.prepare("select h from hashes where path=? and stamp=?"),
      put = db.prepare("insert or replace into hashes values(?,?,?)");
    return {
      get(file) {
        try {
          const st = fs.statSync(file.abs),
            stamp = [st.size, st.mtimeMs, st.ctimeMs, st.ino].join("|");
          return { stamp, h: get.get(file.abs, stamp)?.h || null };
        } catch {
          return { stamp: null, h: null };
        }
      },
      put(file, stamp, h) {
        try {
          if (stamp && h) put.run(file.abs, stamp, h);
        } catch {}
      },
    };
  } catch {
    return null;
  }
}

// SHA-256 of a file, streamed in fixed chunks. Hashes are memoised per report and
// count against a byte budget so a huge library cannot stall the report. A hash
// the scan already stored for the same file and stamp is reused for free.
function hasher(budget = 8 * 1024 ** 3) {
  const memo = new Map(),
    buf = Buffer.allocUnsafe(262144),
    stored = cache();
  let spent = 0;
  function hash(file) {
    if (memo.has(file.abs)) return memo.get(file.abs);
    const known = stored?.get(file);
    if (known?.h) {
      hash.reused++;
      memo.set(file.abs, known.h);
      return known.h;
    }
    if (spent + file.size > budget) {
      hash.skipped = true;
      return null;
    }
    spent += file.size;
    let h = null;
    try {
      const c = crypto.createHash("sha256"),
        fd = fs.openSync(file.abs, "r");
      try {
        for (let n; (n = fs.readSync(fd, buf));) c.update(buf.subarray(0, n));
      } finally {
        fs.closeSync(fd);
      }
      h = c.digest("hex");
      stored?.put(file, known?.stamp, h);
    } catch {
      h = null;
    }
    memo.set(file.abs, h);
    return h;
  }
  hash.skipped = false;
  hash.reused = 0;
  return hash;
}

module.exports = { inventory, hasher, useStore, lower, META, LIMITS };
