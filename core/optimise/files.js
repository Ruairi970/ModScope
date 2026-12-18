// File-level Optimise findings: fully overridden mods, duplicate content and heavy
// assets. Pure analysis over inventories from walk.js. Nothing here writes files.
const CK3 = "1158310";
const CODE = /\.(?:dll|exe|so|dylib|u|upk|pdb)$/;
const ASSET =
  /\.(?:dds|png|tga|jpe?g|bmp|psd|ktx2?|ogg|wav|mp3|flac|bank|fsb|bik|bk2|webm|mp4|mesh|anim|fbx|upk|umap|bundle|assets)$/;
// Uncompressed or lossless formats where a large file usually means real memory cost.
const HEAVY = /\.(?:tga|bmp|psd|wav|flac)$/;
const MB = 1024 * 1024;

const active = (m) => m && !m.missing && !m.plugin && m.enabled !== false;
const name = (mods, i) => mods[i]?.name || "Mod " + i;
const size = (n) =>
  n >= 1024 ** 3
    ? (n / 1024 ** 3).toFixed(2) + " GB"
    : n >= MB
      ? (n / MB).toFixed(1) + " MB"
      : Math.max(1, Math.round(n / 1024)) + " KB";

// A suggestion to disable a mod is only safe when nothing that is still enabled
// declares it as a requirement.
function dependants(mods, i, ignore = -1) {
  return (mods[i].dependants || []).filter(
    (x) => x !== ignore && mods[x] && mods[x].enabled === true,
  );
}

function index(mods, inv) {
  const byPath = new Map(),
    files = new Map();
  for (const [i, m] of mods.entries()) {
    const x = inv.get(i);
    if (!active(m) || !x) continue;
    const own = new Map();
    for (const f of x.files) {
      own.set(f.path, f);
      let list = byPath.get(f.path);
      if (!list) byPath.set(f.path, (list = []));
      list.push(i);
    }
    files.set(i, own);
  }
  return { byPath, files };
}

// CK3 replaces a file when a later-loaded mod ships one at the same relative path.
// A mod whose every content file is replaced that way contributes load time only.
function shadowed({ mods, inv, gameId, idx }) {
  const notes = [],
    cards = [];
  if (gameId !== CK3) {
    notes.push(
      "Fully overridden mods: file priority is only known for Crusader Kings III. Not evaluated for this game.",
    );
    return { cards, notes };
  }
  const enabled = mods
    .map((m, i) => [m, i])
    .filter(([m]) => m.enabled === true && !m.missing && !m.plugin);
  const positions = enabled.map(([m]) => m.pos);
  if (
    !enabled.length ||
    positions.some((x) => !x) ||
    new Set(positions).size !== positions.length
  ) {
    notes.push(
      "Fully overridden mods: the active load order is unknown. Confirm it in Load Order or import the launcher playset, then rerun.",
    );
    return { cards, notes };
  }
  for (const [m, i] of enabled) {
    const x = inv.get(i),
      own = idx.files.get(i);
    if (!x || !own?.size) continue;
    if (x.partial) continue;
    if (m.replace?.length) continue; // replace_path hides base game folders without files
    if ([...own.keys()].some((f) => CODE.test(f))) continue;
    if (dependants(mods, i).length) continue;
    const winners = new Map();
    let all = true;
    for (const path of own.keys()) {
      let best = null;
      for (const j of idx.byPath.get(path))
        if (
          j !== i &&
          mods[j].enabled === true &&
          mods[j].pos > m.pos &&
          (best == null || mods[j].pos > mods[best].pos)
        )
          best = j;
      if (best == null) {
        all = false;
        break;
      }
      winners.set(best, (winners.get(best) || 0) + 1);
    }
    if (!all) continue;
    const ranked = [...winners].sort((a, b) => b[1] - a[1]);
    cards.push({
      kind: "shadowed",
      tone: "suggestion",
      confidence: "High",
      title: "Every file is overridden • " + m.name,
      mods: [i, ...ranked.map(([j]) => j)],
      target: i,
      why:
        "All " +
        own.size +
        " content files in " +
        m.name +
        " are replaced by mods that load later, so the game reads them and then discards them. Disabling it should not change what you see in game.",
      evidence: ranked
        .slice(0, 12)
        .map(
          ([j, n]) =>
            name(mods, j) +
            " (position " +
            mods[j].pos +
            ") replaces " +
            n +
            " of its files",
        ),
      risk: "Low. No enabled mod requires it and it has no code or replace_path. Mods can also contribute through the launcher or saves, so test on a copied save before a long campaign.",
      undo:
        "Enable " +
        m.name +
        " again in the launcher at position " +
        m.pos +
        ".",
      benefit: { files: own.size, bytes: x.bytes },
    });
  }
  return { cards, notes };
}

// Whole-mod duplicates (a re-upload, or a pack that already contains another mod) and
// the total of identical files shipped at the same path by more than one mod.
function duplicates({ mods, inv, gameId, idx, hash }) {
  const cards = [],
    notes = [],
    seen = new Set();
  const ordered =
    gameId === CK3 &&
    [...idx.files.keys()].every((i) => mods[i].enabled === true && mods[i].pos);
  const same = (a, b) => {
    const x = hash(a),
      y = hash(b);
    return x != null && x === y;
  };
  for (const [i, own] of idx.files) {
    if (!own.size || inv.get(i).partial) continue;
    const first = own.values().next().value;
    for (const j of idx.byPath.get(first.path)) {
      if (j === i || seen.has(j + "|" + i)) continue;
      const other = idx.files.get(j);
      if (other.size < own.size) continue;
      let fits = true;
      for (const [path, f] of own) {
        const o = other.get(path);
        if (!o || o.size !== f.size) {
          fits = false;
          break;
        }
      }
      if (!fits) continue;
      let identical = true;
      for (const [path, f] of own)
        if (!same(f, other.get(path))) {
          identical = false;
          break;
        }
      if (!identical) continue;
      const twin = other.size === own.size;
      seen.add(i + "|" + j);
      // Removing i must not change which bytes win at any path it shares with a third mod.
      let conflicts = 0,
        changes = 0;
      for (const [path, f] of own) {
        const rest = idx.byPath.get(path).filter((k) => k !== i && k !== j);
        const differ = rest.filter((k) => !same(f, idx.files.get(k).get(path)));
        if (!differ.length) continue;
        conflicts++;
        if (ordered) {
          const providers = [i, j, ...rest];
          const top = (ids) =>
            ids.reduce((a, b) => (mods[b].pos > mods[a].pos ? b : a));
          const before = top(providers),
            after = top(providers.filter((k) => k !== i));
          if (
            before !== after &&
            !same(
              idx.files.get(before).get(path),
              idx.files.get(after).get(path),
            )
          )
            changes++;
        }
      }
      let drop = i,
        keep = j;
      if (
        twin &&
        dependants(mods, i, j).length &&
        !dependants(mods, j, i).length
      )
        [drop, keep] = [j, i];
      const needed = dependants(mods, drop, keep);
      const blocked =
        needed.length ||
        changes ||
        (mods[drop].dependants || []).includes(keep);
      const label = twin
        ? "Identical copies • " + mods[i].name + " and " + mods[j].name
        : "Already included • " + mods[i].name + " is inside " + mods[j].name;
      const evidence = [
        own.size +
          " of " +
          own.size +
          " content files are byte-identical (SHA-256) at the same paths" +
          (twin ? "." : " in " + mods[j].name + " (" + other.size + " files)."),
      ];
      if (needed.length)
        evidence.push(
          "Required by " + needed.map((k) => name(mods, k)).join(", ") + ".",
        );
      if (conflicts)
        evidence.push(
          conflicts +
            " of these paths are also provided with different content by another mod." +
            (ordered
              ? changes
                ? " Disabling would change the winning file at " +
                  changes +
                  " of them."
                : " The winning file stays the same either way."
              : " Which copy wins is unknown for this game."),
        );
      cards.push({
        kind: "duplicate",
        tone: blocked ? "info" : "suggestion",
        confidence: blocked ? "Low" : conflicts && !ordered ? "Medium" : "High",
        title: label,
        mods: [drop, keep],
        target: blocked ? null : drop,
        why: blocked
          ? "These mods ship the same files, but disabling one would break a requirement or change which file wins, so keep both."
          : "Both mods ship the same bytes, so the game loads this content twice. Keeping only " +
            mods[keep].name +
            " gives the same result with less to load.",
        evidence,
        risk: blocked
          ? "Not suggested."
          : conflicts && !ordered
            ? "Medium. Another mod also edits these paths and this game's file priority is unknown, so confirm in a test session."
            : "Low. The content stays available from " + mods[keep].name + ".",
        undo: "Enable " + mods[drop].name + " again in the launcher.",
        benefit: { files: own.size, bytes: inv.get(drop).bytes },
      });
    }
  }
  // Identical files at one path across mods (not whole mods). Informational total.
  let copies = 0,
    bytes = 0;
  const pairs = new Map();
  for (const [path, ids] of idx.byPath) {
    if (ids.length < 2) continue;
    const groups = new Map();
    for (const i of ids) {
      const f = idx.files.get(i).get(path),
        h = f.size ? hash(f) : null;
      if (!h) continue;
      if (!groups.has(h)) groups.set(h, []);
      groups.get(h).push([i, f.size]);
    }
    for (const g of groups.values())
      if (g.length > 1) {
        copies += g.length - 1;
        bytes += g[0][1] * (g.length - 1);
        const key = g
          .map((x) => x[0])
          .sort((a, b) => a - b)
          .slice(0, 2)
          .join("|");
        pairs.set(key, (pairs.get(key) || 0) + g[0][1]);
      }
  }
  if (copies)
    cards.push({
      kind: "duplicate-files",
      tone: "info",
      confidence: "High",
      title: copies + " duplicate files across mods (" + size(bytes) + ")",
      mods: [
        ...new Set([...pairs.keys()].flatMap((k) => k.split("|").map(Number))),
      ].slice(0, 40),
      why: "Several mods ship byte-identical files at the same path, commonly shared libraries or bundled compatibility files. This is usually harmless and is listed for context only.",
      evidence: [...pairs]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10)
        .map(
          ([k, n]) =>
            k
              .split("|")
              .map((i) => name(mods, +i))
              .join(" and ") +
            " share " +
            size(n),
        ),
      risk: "Informational. Do not remove files from mods.",
      undo: "Nothing to undo.",
      benefit: { files: copies, bytes },
    });
  if (hash.skipped)
    notes.push(
      "Duplicate check reached its hashing budget. Some duplicates may be missing.",
    );
  return { cards, notes };
}

function assets({ mods, inv, idx }) {
  const cards = [],
    perMod = [];
  let total = 0;
  const all = [];
  for (const [i, own] of idx.files) {
    const x = inv.get(i);
    total += x.bytes;
    let asset = 0;
    for (const f of own.values())
      if (ASSET.test(f.path)) {
        asset += f.size;
        all.push({ i, path: f.path, size: f.size });
      }
    perMod.push({ i, bytes: x.bytes, asset });
  }
  if (!total) return { cards, notes: [], total };
  perMod.sort((a, b) => b.bytes - a.bytes);
  const top = perMod.filter((x) => x.bytes).slice(0, 10);
  cards.push({
    kind: "size",
    tone: "info",
    confidence: "High",
    title:
      "Load size by mod • " + size(total) + " in " + perMod.length + " mods",
    mods: top.map((x) => x.i),
    why: "Larger mods take longer to read from disk and can use more memory. This is the measured size of each enabled mod, with the part that is textures, audio and models.",
    evidence: top.map(
      (x) =>
        name(mods, x.i) +
        " · " +
        size(x.bytes) +
        " (" +
        ((100 * x.bytes) / total).toFixed(1) +
        "% of total, " +
        size(x.asset) +
        " assets)",
    ),
    risk: "Informational. Size alone is not a problem: decide based on what you use.",
    undo: "Nothing to undo.",
    benefit: { bytes: total },
  });
  all.sort((a, b) => b.size - a.size);
  const big = all.slice(0, 15);
  const heavy = all.filter((x) => HEAVY.test(x.path) && x.size >= 8 * MB);
  if (big.length)
    cards.push({
      kind: "assets",
      tone: "info",
      confidence: "High",
      title: "Largest assets",
      mods: [...new Set(big.map((x) => x.i))],
      why:
        "The largest individual textures, audio and model files across enabled mods." +
        (heavy.length
          ? " " +
            heavy.length +
            " are 8 MB or more in an uncompressed or lossless format (TGA, BMP, PSD, WAV or FLAC), which usually costs more memory than a compressed equivalent."
          : ""),
      evidence: big.map(
        (x) =>
          size(x.size) +
          " · " +
          x.path +
          " · " +
          name(mods, x.i) +
          (HEAVY.test(x.path) && x.size >= 8 * MB ? " · uncompressed" : ""),
      ),
      risk: "Informational. Never edit or delete files inside a mod: look for an optional lower-resolution version from its author instead.",
      undo: "Nothing to undo.",
      benefit: { bytes: big.reduce((a, b) => a + b.size, 0) },
    });
  return { cards, notes: [], total };
}

module.exports = { shadowed, duplicates, assets, index, size, active, ASSET };
