// Lean textures plan: what each winning texture costs in texture memory and what
// a smaller copy would save. Read-only. Estimates are of Direct3D texture
// allocations (sum of mip level sizes), not of total game memory.
const crypto = require("crypto");
const dds = require("./dds");
const { inventory, vanilla } = require("./inventory");
const { hasher } = require("../optimise/walk");

const CK3 = "1158310";
const CAPS = [4096, 2048, 1024];
const FLOOR = 256;
// Opt-in categories (Assisted). Safe needs no switch.
const CATEGORIES = {
  portraits: "Portraits: clothes, hair and headgear (gfx/portraits)",
  other: "Other folders outside gfx/models",
  partial: "Textures with a partial mip chain",
  unusual: "Formats the base game does not use for that role",
  compress: "Compress uncompressed textures (Windows, texconv)",
  mips: "Add missing mips, then apply the cap (Windows, texconv)",
};
// Hard rule 5: data or pixel-exact textures are never touched.
const AREAS_OFF = new Set(["map", "interface", "coat_of_arms", "fx"]);
const NAMES_OFF =
  /heightmap|province|lookup|flatmap|colormap|indirection|palette|_mask\.dds$/;
function excluded(path) {
  let x = path.toLowerCase(),
    a = dds.area(x),
    base = x.replace(/^.*\//, "");
  if (AREAS_OFF.has(a)) return "Excluded folder gfx/" + a;
  if (/(^|\/)fonts?\//.test(x) || /font/.test(base)) return "Font";
  if (/(^|\/)cursors?\//.test(x) || /cursor/.test(base)) return "Cursor";
  let m = base.match(NAMES_OFF);
  if (m) return "Data texture (" + m[0].replace(/\.dds$/, "") + ")";
  return "";
}
// Texture bytes for a header after removing k top levels, optionally in another
// block format (compression) and with a full chain (generated mips).
function cost(info, k, { block, full } = {}) {
  let f = block
      ? { block }
      : info.block
        ? { block: info.block }
        : { bpp: info.bpp },
    mips = full ? dds.fullChain(info.w, info.h) : info.mips,
    n = 0;
  for (let i = k; i < mips; i++)
    n += dds.levelSize(f, Math.max(1, info.w >> i), Math.max(1, info.h >> i));
  return n;
}
const levelsAbove = (info, cap) => {
  let k = 0;
  while (Math.max(info.w >> k, info.h >> k) > cap) k++;
  return k;
};
// Formats allowed for writing a new format: those vanilla ships for the role.
function allowed(vf, area, role) {
  let set = vf.formats[area + "|" + role] || {};
  if (!Object.keys(set).length && area !== "models")
    set = vf.formats["models|" + role] || {};
  return set;
}
const has = (set, bc) =>
  Object.keys(set).some((k) => k.split(":")[0].startsWith(bc));
const count = (set, bc) =>
  Object.entries(set)
    .filter(([k]) => k.split(":")[0].startsWith(bc))
    .reduce((n, [, v]) => n + v, 0);
const dx10Only = (set, bc) =>
  Object.keys(set).some((k) => k === bc + "_UNORM:dx10") &&
  !(bc + ":dx9" in set);
// Decide what could be done to one winning texture at one cap.
// Returns { op, tier, category?, reason, after, save, target? }.
function classify(t, cap, vf) {
  let report = (reason) => ({ tier: "Report", reason, save: 0 });
  if (!t.info) return report("Unreadable header: " + t.error);
  let i = t.info,
    why = excluded(t.path);
  if (why) return report(why);
  if (i.kind !== "2d") return report("Not a 2D texture (" + i.kind + ")");
  if (i.layout !== "exact")
    return report("File size does not match its header (" + i.layout + ")");
  if (!i.gpu) return report("Unknown format " + i.format);
  let k = levelsAbove(i, cap),
    tierFor = (cat) => {
      if (t.area === "portraits") return "portraits";
      if (t.area !== "models") return "other";
      return cat;
    };
  // Uncompressed colour or normal textures: compression (Phase 3).
  if (i.bpp && !i.block) {
    if (!i.compressible)
      return report(
        "Uncompressed " + i.format + " (no safe compressed format)",
      );
    let set = allowed(vf, t.area, t.role),
      target = null;
    if (t.role === "normal") {
      // Normal maps keep their channels: BC3 only, and only if vanilla uses it.
      let names = Object.keys(set).map((x) => x.split(":")[0]);
      if (names.length && names.every((x) => x === "BC3")) target = "BC3";
      else
        return report(
          "Uncompressed normal map; the game's normal format is not plain BC3",
        );
    } else if (has(set, "BC3") || has(set, "BC1"))
      // Follow the format the game uses most for this role. Where that is BC1,
      // BC1 only when every pixel is opaque (checked at build), otherwise BC3.
      target = count(set, "BC1") > count(set, "BC3") ? "BC1" : "BC3";
    else return report("Uncompressed; the game ships no BC1/BC3 for this role");
    let opaqueOnly = target === "BC1" && i.alpha,
      fallback = opaqueOnly && has(set, "BC3") ? "BC3" : null;
    if (i.srgb)
      return report(
        "Uncompressed sRGB texture; left alone to keep colour space",
      );
    // Estimate with BC3 when the texture may turn out to need it.
    let block = target === "BC1" && !fallback ? 8 : 16,
      kk = levelsAbove(i, cap),
      // texconv -m 0 always writes a full chain, so the cost counts one.
      after = cost(i, kk, { block, full: true });
    let dims = [Math.max(1, i.w >> kk), Math.max(1, i.h >> kk)];
    if (dims.some((x) => x % 4))
      return report("Size not a multiple of 4 after compression");
    return {
      op: "compress",
      tier: "Assisted",
      category: "compress",
      target,
      opaqueOnly,
      fallback,
      dx10: dx10Only(set, target),
      strip: kk,
      reason:
        "Uncompressed " +
        i.format +
        " → " +
        target +
        (opaqueOnly ? " if fully opaque" : "") +
        (kk ? ", capped" : ""),
      save: Math.max(0, i.gpu - after),
      after,
    };
  }
  if (k === 0) return { tier: "None", reason: "At or under the cap", save: 0 };
  if (i.mips <= k) {
    let after = cost(i, k, { full: true });
    if (i.mips > 1 || Math.max(i.w >> k, i.h >> k) < FLOOR)
      return report("Not enough mip levels to reach the cap");
    if ((i.w >> k) % 4 || (i.h >> k) % 4)
      return report("Size would not be a multiple of 4");
    return {
      op: "mips",
      tier: "Assisted",
      category: "mips",
      strip: k,
      reason: "No mip chain; generate mips then cap",
      save: Math.max(0, i.gpu - after),
      after,
    };
  }
  let w = Math.max(1, i.w >> k),
    h = Math.max(1, i.h >> k);
  if (Math.max(w, h) < FLOOR)
    return report("Result would be under " + FLOOR + " px");
  if (i.block && (w % 4 || h % 4))
    return report("Size would not be a multiple of 4");
  let after = cost(i, k),
    category = null;
  if (vf.found) {
    let set = vf.formats[t.area + "|" + t.role] || {};
    if (
      Object.keys(set).length &&
      !Object.keys(set).some((x) => x.split(":")[0] === i.format)
    )
      category = "unusual";
  }
  if (!i.full) category ??= "partial";
  category = tierFor(category);
  return {
    op: "strip",
    tier: category ? "Assisted" : "Safe",
    category,
    strip: k,
    reason:
      "Remove " +
      k +
      (k === 1 ? " mip level" : " mip levels") +
      ": " +
      i.w +
      "×" +
      i.h +
      " → " +
      w +
      "×" +
      h,
    save: i.gpu - after,
    after,
  };
}
// Is a planned item chosen under these settings?
function chosen(item, settings = {}) {
  if (item.tier === "Safe" || item.tier === "Assisted") {
    let mod = settings.mods?.[item.modPath] || {};
    if (mod.off) return false;
    if (item.tier === "Safe") return true;
    return !!settings.categories?.[item.category] && mod.assisted !== false;
  }
  return false;
}
const orderHash = (order) =>
  crypto
    .createHash("sha256")
    .update(JSON.stringify(order.map((x) => x.path)))
    .digest("hex");
// Full analysis with absolute paths, used by the build. `inv` and `vf` can be
// passed in to reuse an inventory.
function analyse(s, { inv, vf, progress = () => {} } = {}) {
  if (String(s.gameId) !== CK3)
    throw Error("Lean textures is for Crusader Kings III.");
  inv ??= inventory(s, progress);
  vf ??= vanilla(s.vanilla, progress);
  let items = inv.winners.map((t) => {
    let at = {};
    for (let c of CAPS) at[c] = classify(t, c, vf);
    return { ...t, modPath: s.mods[t.mod].path, at };
  });
  return { inv, vf, items, orderHash: orderHash(inv.order) };
}
const empty = () => ({ n: 0, bytes: 0 });
// What the UI shows. Small: tables and the largest 30 textures.
function plan(s, opts = {}) {
  let start = Date.now(),
    { inv, vf, items, orderHash: oh } = analyse(s, opts),
    mods = new Map(),
    reasons = {},
    total = { n: 0, gpu: 0, files: 0 },
    unc = empty(),
    nomips = empty();
  const modRow = (i) => {
    if (!mods.has(i)) {
      let m = s.mods[i];
      mods.set(i, {
        i,
        name: m.name,
        path: m.path,
        pos: m.pos,
        n: 0,
        gpu: 0,
        bytes: 0,
        areas: {},
        caps: Object.fromEntries(
          CAPS.map((c) => [c, { safe: empty(), cat: {} }]),
        ),
        uncompressed: empty(),
        nomips: 0,
        skipped: 0,
      });
    }
    return mods.get(i);
  };
  for (let t of items) {
    let r = modRow(t.mod),
      gpu = t.info?.gpu || 0;
    r.n++;
    r.gpu += gpu;
    r.bytes += t.size;
    let a = (r.areas[t.area] ??= {
      n: 0,
      gpu: 0,
      caps: Object.fromEntries(CAPS.map((c) => [c, 0])),
    });
    a.n++;
    a.gpu += gpu;
    total.n++;
    total.gpu += gpu;
    total.files += t.size;
    if (t.info?.bpp && !t.info.block) {
      r.uncompressed.n++;
      r.uncompressed.bytes += gpu;
      unc.n++;
      unc.bytes += gpu;
    }
    if (t.info && t.info.mips <= 1 && Math.max(t.info.w, t.info.h) > 256) {
      r.nomips++;
      nomips.n++;
      nomips.bytes += gpu;
    }
    for (let c of CAPS) {
      let x = t.at[c],
        bucket = r.caps[c];
      if (x.tier === "Safe") {
        bucket.safe.n++;
        bucket.safe.bytes += x.save;
        a.caps[c] += x.save;
      } else if (x.tier === "Assisted") {
        let b = (bucket.cat[x.category] ??= empty());
        b.n++;
        b.bytes += x.save;
      } else if (x.tier === "Report" && c === 2048) {
        r.skipped++;
        let key = x.reason
          .replace(/:.*$/, "")
          .replace(/\(.*\)$/, "")
          .trim();
        reasons[key] = (reasons[key] || 0) + 1;
      }
    }
  }
  // Identical content at different paths (report only): same size first, then hash.
  let hash = hasher(opts.hashBudget ?? 4 * 1024 ** 3),
    bySize = new Map(),
    duplicates = [];
  for (let t of items)
    if (t.size > 1024 * 1024) {
      let l = bySize.get(t.size);
      if (!l) bySize.set(t.size, (l = []));
      l.push(t);
    }
  for (let [size, l] of bySize) {
    if (l.length < 2) continue;
    let groups = new Map();
    for (let t of l) {
      let h = hash({ abs: t.abs, size });
      if (!h) continue;
      if (!groups.has(h)) groups.set(h, []);
      groups.get(h).push(t);
    }
    for (let g of groups.values())
      if (g.length > 1)
        duplicates.push({
          size,
          gpu: g[0].info?.gpu || 0,
          copies: g.map((t) => ({ path: t.rel, mod: s.mods[t.mod].name })),
        });
  }
  duplicates.sort(
    (a, b) => b.gpu * (b.copies.length - 1) - a.gpu * (a.copies.length - 1),
  );
  let top = items
    .filter((t) => t.info)
    .sort((a, b) => (b.info.gpu || 0) - (a.info.gpu || 0))
    .slice(0, 30)
    .map((t) => ({
      path: t.rel,
      mod: s.mods[t.mod].name,
      bytes: t.size,
      gpu: t.info.gpu,
      format: t.info.format,
      w: t.info.w,
      h: t.info.h,
      mips: t.info.mips,
      area: t.area,
      tier: t.at[2048].tier,
      reason: t.at[2048].reason,
    }));
  let summary = Object.fromEntries(
    CAPS.map((c) => {
      let safe = 0,
        cat = {};
      for (let r of mods.values()) {
        safe += r.caps[c].safe.bytes;
        for (let [k, v] of Object.entries(r.caps[c].cat))
          cat[k] = (cat[k] || 0) + v.bytes;
      }
      return [c, { safe, cat }];
    }),
  );
  let report = items
    .filter((t) => t.at[2048].tier === "Report")
    .slice(0, 300)
    .map((t) => ({
      path: t.rel,
      mod: s.mods[t.mod].name,
      reason: t.at[2048].reason,
    }));
  return {
    time: Date.now(),
    elapsed: Date.now() - start,
    scanTime: s.time,
    gameVersion: s.version || "",
    orderHash: oh,
    caps: CAPS,
    categories: CATEGORIES,
    total,
    summary,
    uncompressed: unc,
    nomips,
    mods: [...mods.values()].sort(
      (a, b) => b.caps[2048].safe.bytes - a.caps[2048].safe.bytes,
    ),
    top,
    reasons,
    report,
    duplicates: duplicates.slice(0, 50),
    duplicateCount: duplicates.length,
    duplicatesSkipped: hash.skipped,
    overridden: {
      n: inv.overridden.length,
      bytes: inv.overridden.reduce((n, x) => n + x.size, 0),
    },
    hidden: inv.hidden.length,
    vanilla: { found: vf.found, count: vf.count, formats: vf.formats },
    lean: inv.lean,
    notes: [
      ...inv.notes.slice(0, 50),
      ...(vf.found
        ? []
        : [
            "The game's own gfx folder was not found, so formats could not be checked against it.",
          ]),
    ],
  };
}
module.exports = {
  plan,
  analyse,
  classify,
  chosen,
  excluded,
  cost,
  CAPS,
  CATEGORIES,
  CK3,
  FLOOR,
  orderHash,
};
