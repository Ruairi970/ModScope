// Read-only XCOM 2 adapter. Sources and boundaries are in docs/Diagnostic-rules.md.
const { list, read, j, lower } = require("./discovery");
const { ini } = require("./formats");
const semver = require("semver");
const { createHash } = require("crypto");
const unique = (xs) => [...new Set(xs)];
const unquote = (x) => x.replace(/^"(.*)"$/, "$1");

// AML's category export includes a leading tab and arbitrary column padding.
// A profile expresses an enabled set. Its displayed row order is not INI order.
function parseAML(text) {
  const ids = [];
  for (const line of text.split(/\r?\n/)) {
    const fields = line
      .trim()
      .split("\t")
      .map((x) => x.trim());
    if (
      fields.length < 3 ||
      !fields[1] ||
      !/^(?:Unknown|\d+|https?:\/\/steamcommunity\.com\/sharedfiles\/filedetails\/?\?id=\d+)$/i.test(
        fields[2],
      )
    )
      continue;
    ids.push(fields[1]);
  }
  return ids.length ? unique(ids) : null;
}

function metadata(g, m) {
  const manifests = list(m.path).filter(
    (x) => x.isFile() && /\.xcommod(?:-disabled)?$/i.test(x.name),
  );
  if (!manifests.length) return;
  const found = manifests.filter((x) => /\.xcommod$/i.test(x.name));
  if (found.length > 1 || (!found.length && manifests.length > 1)) {
    m.requires = [];
    m.xcomAmbiguous = true;
    throw Error("Multiple XComMod descriptors. Verify the installation root.");
  }
  m.amlDisabled = found.length === 0;
  const f = (found[0] || manifests[0]).name;
  const rows = ini(read(j(m.path, f))).filter(
    (x) => lower(x.section) === "mod",
  );
  const get = (k) => rows.findLast((x) => lower(x.k) === k)?.v;
  m.descriptor = f;
  m.id = f.replace(/\.xcommod(?:-disabled)?$/i, "");
  m.name = get("title") || m.name;
  const published = get("publishedfileid");
  // A local development copy can carry the Workshop ID of its upstream version.
  if (/^[1-9]\d*$/.test(published)) m.publishedId = published;
  if (/^(true|false)$/i.test(get("requiresxpack")))
    m.requiresXPack = lower(get("requiresxpack")) === "true";
  // Non-standard extension used by existing ModScope profiles. Never interpret a
  // DLC entitlement as a missing local mod or assume a stock descriptor has it.
  m.requires = unique(
    rows
      .filter((x) => /^requiredmods?$/i.test(x.k) && !["-", "!"].includes(x.op))
      .flatMap((x) => x.v.split(","))
      .map((x) => unquote(x.trim()))
      .filter(Boolean),
  );
  m.declaredDLC = unique(
    rows.filter((x) => /^requireddlcs?$/i.test(x.k)).map((x) => x.v),
  );
}

function definitions(path, text) {
  const out = [];
  // Only the Config subtree contributes mod configuration. Don't count examples
  // under readme folders or source trees as installed engine settings.
  if (!/^config\/[^/]+\.ini$/i.test(path)) return out;
  let section = "";
  const lines = text.split(/\r?\n/);
  for (let n = 0; n < lines.length; n++) {
    const line = lines[n].trim();
    if (
      !line ||
      line.startsWith(";") ||
      line.startsWith("#") ||
      line.startsWith("//")
    )
      continue;
    if (line.startsWith("[")) {
      section = lower(line.match(/^\[([^\]]+)\]\s*(?:;.*)?$/)?.[1]?.trim());
      continue;
    }
    if (!section) continue;
    let eq = line.indexOf("=");
    if (eq < 1) continue;
    const op = "!+-.".includes(line[0]) ? line[0] : "";
    const key = lower(line.slice(op.length, eq).trim());
    if (!key || key.length > 256 || section.length > 512) continue;
    const raw = line.slice(eq + 1).trim();
    // Do not normalize the contents of an array member. UE3 removals require
    // an exact textual match, including internal whitespace and leading zeroes.
    const val = createHash("sha256").update(raw).digest("hex");
    const x = {
      xcom: true,
      key: path + "/" + section + "/" + key,
      op,
      val,
      sample: op + raw.slice(0, 260),
      line: n + 1,
      kind: op ? "array" : "setting",
    };
    if (key === "modclassoverrides") {
      x.kind = "class";
      const base = raw.match(/\bBaseGameClass\s*=\s*"?([\w.]+)/i)?.[1];
      const to = raw.match(/\bModClass\s*=\s*"?([\w.]+)/i)?.[1];
      if (base && to) {
        x.base = lower(base);
        x.to = lower(to);
      }
    }
    const dependency = section.match(/^(.+?)\s+chmoddependency$/);
    if (
      dependency &&
      path === "config/xcomgame.ini" &&
      /^(?:(?:ignore)?(?:required|incompatible)mods|requiredhighlanderversion)$/.test(
        key,
      )
    ) {
      x.owner = dependency[1];
      x.field = key;
      if (raw.length <= 512) x.target = unquote(raw);
    }
    out.push(x);
    if (out.length > 50000) throw Error("XCOM INI row limit");
  }
  return out;
}

// Apply operations within a single file only. ActiveMods is not the engine's
// config layering order. Cross-mod clears/removals require an explicit caveat.
function replay(rows) {
  const active = new Map(),
    removed = new Set();
  let reset = false;
  for (const x of rows) {
    if (x.op === "!" || !x.op) {
      active.clear();
      removed.clear();
      reset = true;
    }
    if (x.op === "!") continue;
    if (x.op === "-") {
      active.delete(x.val);
      removed.add(x.val);
    } else {
      active.set(x.val, x);
      removed.delete(x.val);
    }
  }
  return { active, removed, reset };
}
function partition(group) {
  const byMod = new Map();
  for (const x of group) {
    if (!byMod.has(x.i)) byMod.set(x.i, []);
    byMod.get(x.i).push(x);
  }
  return [...byMod.values()].map((rows) => ({ i: rows[0].i, ...replay(rows) }));
}
function version(raw) {
  const part = (name) =>
    raw.match(new RegExp("\\b" + name + "Version\\s*=\\s*(\\d+)", "i"))?.[1];
  return semver.valid(["Major", "Minor", "Patch"].map(part).join("."));
}
function dependencies({ mods, defs, errors }) {
  const ignored = new Set(),
    silent = new Set(),
    declarations = [];
  const targets = new Map();
  for (const [i, m] of mods.entries()) {
    if (!m.descriptor || m.enabled === false || m.missing || m.amlDisabled)
      continue;
    const key = lower(m.id);
    targets.set(key, targets.has(key) ? null : i);
  }
  for (const group of defs.values()) {
    if (!group[0].owner) continue;
    const owner = targets.get(group[0].owner);
    if (owner == null) continue;
    const valid = group.filter(
      (x) => mods[x.i].enabled === true || x.i === owner,
    );
    const plans = partition(valid);
    if (plans.length > 1 && plans.some((p) => p.reset || p.removed.size)) {
      errors.push("Unknown Highlander rule precedence: " + group[0].key);
      continue;
    }
    for (const plan of plans)
      for (const x of plan.active.values()) {
        if (!x.target) continue;
        const mod = mods[owner];
        (mod.chDeclarations ??= []).push({
          provider: mods[x.i].id,
          file: x.file,
          line: x.line,
          field: x.field,
          target: x.target,
        });
        switch (x.field) {
          case "ignorerequiredmods":
            if (mod.enabled === true) ignored.add(lower(x.target));
            break;
          case "ignoreincompatiblemods":
            if (mod.enabled === true) silent.add(lower(x.target));
            break;
          case "requiredhighlanderversion":
            mod.highlanderMin = version(x.target);
            break;
          default:
            declarations.push([mod, x.field, x.target]);
        }
      }
  }
  for (const [m, field, target] of declarations) {
    const required = field === "requiredmods";
    if ((required ? ignored : silent).has(lower(target))) {
      (m.chSuppressed ??= []).push({ field, target });
      continue;
    }
    const list = m[required ? "requires" : "incompatible"];
    if (!list.some((x) => lower(x) === lower(target))) list.push(target);
  }
}

function analyze({ mods, defs, issue, g }) {
  const highlander = mods.findIndex(
    (x) =>
      lower(x.id) === "x2wotccommunityhighlander" && x.enabled && !x.missing,
  );
  for (const [i, m] of mods.entries()) {
    if (m.enabled === false || m.missing) continue;
    if (m.requiresXPack === true && g.wotc !== true)
      issue(
        "Version",
        m.enabled ? "High" : "Informational",
        "Requires War of the Chosen • " + m.id,
        [i],
        "Confirm the intended edition in Settings. The descriptor requires the expansion. Ownership is unknown.",
        m.descriptor,
        "Confirmed",
      );
    if (m.highlanderMin) {
      const actual = semver.valid(mods[highlander]?.version);
      if (!actual || semver.lt(actual, m.highlanderMin))
        issue(
          "Version",
          actual && m.enabled ? "Moderate" : "Informational",
          (actual ? "Below declared" : "Check declared") +
            " Highlander version " +
            m.highlanderMin,
          highlander < 0 ? [i] : unique([i, highlander]),
          "Verify the Highlander build in game before updating. The in-game version warning depends on launch options.",
          "config/xcomgame.ini",
          actual ? "Strong" : "Unknown",
        );
    }
  }
  for (const [key, group] of defs) {
    if (!group[0].xcom || group[0].owner) continue;
    const rows = group.filter(
      (x) => mods[x.i].enabled !== false && !mods[x.i].amlDisabled,
    );
    const plans = partition(rows);
    if (plans.length < 2) continue;
    const values = plans.flatMap((p) => [...p.active.values()]);
    function report(
      ids,
      title,
      action,
      severity = "Moderate",
      confidence = "Moderate",
    ) {
      if (ids.length < 2) return;
      const active = ids.every((i) => mods[i].enabled === true);
      const set = new Set(ids);
      issue(
        "Definitions",
        active ? severity : "Informational",
        title,
        ids,
        (active ? "" : "Confirm both providers are enabled. ") + action,
        rows[0].file,
        active ? confidence : "Unknown",
        rows.filter((x) => set.has(x.i)).slice(0, 100),
      );
    }
    if (group[0].kind === "class") {
      const bases = Map.groupBy(
        values.filter((x) => x.base),
        (x) => x.base,
      );
      for (const [base, overrides] of bases) {
        if (unique(overrides.map((x) => x.to)).length < 2) continue;
        const destructive = plans.some(
          (p) => p.reset || overrides.some((x) => p.removed.has(x.val)),
        );
        const engine = /^config\/xcomengine\.ini\/engine\.engine\//.test(key);
        // A deliberate withdrawal in one provider may reconcile the two
        // overrides. Retain the ordering caveat even for that exact pattern.
        const withdrawal =
          overrides.length === 2 &&
          plans.length === 2 &&
          plans.some(
            (p) =>
              !p.reset &&
              overrides.some((x) => x.i !== p.i && p.removed.has(x.val)) &&
              overrides.some((x) => x.i === p.i),
          );
        if (withdrawal) {
          report(
            unique(overrides.map((x) => x.i)),
            "Explicit class withdrawal • " + base,
            "One provider removes the exact entry supplied by the other. If the removal runs first, both registrations can remain. Verify the merged XComEngine.ini and startup log before changing anything.",
            "Informational",
            "Strong",
          );
          continue;
        }
        report(
          unique(overrides.map((x) => x.i)),
          "Competing class/" + base,
          "Different ModClass targets replace one base class. Check for a consolidated override or test the providers separately. ActiveMods order cannot select a winner.",
          engine && !destructive
            ? "High"
            : engine
              ? "Moderate"
              : "Informational",
          engine && !destructive ? "Strong" : "Moderate",
        );
      }
      continue;
    }
    const ids = plans.map((p) => p.i);
    if (rows.every((x) => !x.op)) {
      if (unique(values.map((x) => x.val)).length > 1)
        report(
          ids,
          "Competing assignments • " + key,
          "Compare the final assignments within each provider. A scalar retains one value, but the loading sequence and variable type are unverified.",
        );
      continue;
    }
    const removals = new Map();
    for (const p of plans)
      for (const token of p.removed) {
        if (!removals.has(token)) removals.set(token, []);
        removals.get(token).push(p.i);
      }
    const affected = new Set();
    for (const x of values)
      for (const i of removals.get(x.val) || []) {
        affected.add(i);
        affected.add(x.i);
      }
    for (const p of plans)
      if (p.reset)
        for (const x of values)
          if (p.i !== x.i) {
            affected.add(p.i);
            affected.add(x.i);
          }
    if (affected.size > 1)
      report(
        [...affected],
        "Order-sensitive array • " + key,
        "An exact removal, clear or replacement can discard another provider’s addition. Verify merged settings in a test profile. The launcher checklist cannot determine configuration order.",
      );
  }
}
module.exports = { parseAML, metadata, definitions, dependencies, analyze };
