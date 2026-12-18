// Read only Irony's collection selector and descriptor sequence. Never follow stored paths.
const fs = require("fs"),
  p = require("path"),
  { read } = require("../core/discovery"),
  { adapter, inventory } = require("../core/adapters");
function files(root) {
  const found = [];
  for (const sub of ["IronyModManager", "Irony Mod Manager"]) {
    const dir = p.join(root, "Mario", sub);
    try {
      for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
        if (f.isFile() && /^database(?:_\d+(?:\.\d+)*)?\.json$/i.test(f.name))
          found.push(p.join(dir, f.name));
      }
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
    }
  }
  return found.sort((a, b) =>
    p.basename(b).localeCompare(p.basename(a), "en", { numeric: true }),
  );
}
function list(x) {
  return Array.isArray(x) ? x : x?.$values;
}
function decode(data) {
  const storage = list(data);
  let rows = list(
    storage?.find((x) => x?.Name === "ModCollection")?.Value ??
      data?.ModCollection,
  );
  if (!Array.isArray(rows)) throw Error("Unsupported Irony database format");
  let choices = rows.filter(
    (x) =>
      x?.IsSelected === true &&
      typeof x.Game === "string" &&
      /^(CrusaderKings3|CK3|Crusader Kings III|1158310)$/i.test(x.Game),
  );
  if (choices.length !== 1)
    throw Error(
      choices.length
        ? "Multiple selected CK3 collections"
        : "No selected CK3 collection",
    );
  const c = choices[0],
    mods = list(c.Mods);
  if (
    !Array.isArray(mods) ||
    mods.length > 20000 ||
    !mods.every((x) => typeof x === "string" && /\.mod$/i.test(x))
  )
    throw Error("Unsupported descriptor list");
  return {
    collection: typeof c.Name === "string" ? c.Name : "Unnamed",
    descriptors: mods.map((x) => p.win32.basename(x)),
  };
}
function inspect(game, root, manual, use) {
  const info = {
    source: "CK3 launcher hints",
    status: "Irony database not found",
  };
  try {
    const db = manual ? [manual] : files(root);
    if (!db.length) return { info };
    if (db.length > 1)
      info.notice =
        "Multiple databases found. Highest version selected. Choose a specific database if needed.";
    const file = db[0];
    info.database = manual ? "Manually chosen" : p.basename(file);
    info.saved = fs.lstatSync(file).mtimeMs;
    const { collection, descriptors } = decode(
      JSON.parse(read(file, 64 * 1024 * 1024)),
    );
    info.collection = collection;
    const a = adapter(game),
      warnings = [],
      mods = inventory(game, a, warnings);
    const norm = (x) => p.win32.basename(x).toLowerCase();
    let applied;
    try {
      applied = a.order()?.map(norm);
    } catch {}
    const index = new Map();
    for (let m of mods) {
      if (m.missing) continue;
      for (let alias of [
        m.external,
        m.workshop && "ugc_" + m.workshop + ".mod",
        ...m.alias.filter((x) => /\.mod$/i.test(x)),
      ]) {
        if (!alias) continue;
        const k = norm(alias);
        if (!index.has(k)) index.set(k, new Set());
        index.get(k).add(m);
      }
    }
    const order = [],
      seen = new Set();
    info.entries = descriptors.map((descriptor, i) => {
      const k = norm(descriptor),
        matches = [...(index.get(k) || [])];
      const m = matches.length === 1 ? matches[0] : null;
      const status = !matches.length
        ? "Missing"
        : !m
          ? "Ambiguous"
          : seen.has(m.path)
            ? "Repeated"
            : "Matched";
      if (status === "Matched") {
        order.push(m.path);
        seen.add(m.path);
      }
      return {
        position: i + 1,
        descriptor,
        status,
        workshop: m?.workshop,
        name: m?.name,
        launcherPosition: applied ? applied.indexOf(k) + 1 || null : undefined,
      };
    });
    info.launcherOrder = applied;
    info.comparison = !applied
      ? "CK3 list unavailable"
      : JSON.stringify(applied) === JSON.stringify(descriptors.map(norm))
        ? "Same order"
        : "Different lists or order";
    info.unresolved = descriptors.length - order.length;
    info.status = info.unresolved
      ? "Incomplete mapping. Check missing or duplicate entries."
      : "Selected CK3 collection found";
    if (use && !info.unresolved) {
      info.source = "Irony saved selection";
      return { info, order };
    }
  } catch (e) {
    info.status = /^(Unsupported|Multiple selected|No selected)/.test(e.message)
      ? e.message
      : "Could not read Irony database. Check file, format and 64 MiB limit.";
  }
  return { info };
}
module.exports = { inspect, decode };
