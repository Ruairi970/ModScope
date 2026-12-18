// Turn a grouped log message and its exact index matches into a specific next step.
// The advice names the mods and identifiers involved and says which change to try first in a duplicate playset.
// It only uses what the scan indexed: no guess is made from similar names.
const { lower } = require("./discovery");

const missing =
  /\b(?:missing|unknown|undefined|unresolved|unrecogni[sz]ed|not (?:found|defined|registered|loaded)|does(?:n.t| not) exist|no (?:such|definition|def)\b|could(?:n.t| not) (?:find|resolve|load|locate|fetch)|can(?:no|')t (?:find|load|resolve|locate)|failed to (?:find|fetch|resolve|load|locate|get)|unable to (?:find|load|resolve|locate)|invalid (?:reference|key|id|token|database (?:key|entry)|scripted (?:trigger|effect)|trait|culture|faith|modifier))/i;
// Scope and target failures concern runtime context, not a missing definition.
const scope = /\bscope\b|context switch|event[ _]target/i;
const duplicate =
  /\bduplicate|already (?:defined|exists|registered|declared|in use)|redefin|defined (?:twice|more than once|multiple times)|database conflict|overrides? (?:an )?existing/i;
const version =
  /(?:built|made|compiled|designed) for (?:game )?(?:version|v?\d)|not (?:compatible|supported) with (?:this |the |current )?(?:game )?version|version mismatch|(?:mod|game) version (?:is )?(?:too )?(?:old|new)|requires (?:a newer|newer|game version|version)|outdated|supported_?version/i;
const patching =
  /harmony|failed to patch|patch(?:ing)? (?:exception|failed|failure|error)|error (?:while |when |in )?patching|exception (?:while |when |in )?patching/i;
const masterMissing = [
  /missing masters?\b[:\s]*['"]?([^'"\n,;]+?\.es[mlp])\b/i,
  /master (?:file )?['"]?([^'"\s,;]+\.es[mlp])['"]? (?:is )?(?:missing|not found|not loaded)/i,
  /requires (?:the )?master ['"]?([^'"\s,;]+\.es[mlp])/i,
];
const pluginName = /([^\s'"/\\:]+\.es[mlp])\b/gi;
const assembly =
  /could not load (?:file or )?(?:assembly|type)[^'"\w]*['"]?([\w.-]+?)(?:,|'|"|\s|$)/i;
const loaded = new Set(["Enabled", "Unknown"]);
const order = { Strong: 0, Moderate: 1, Weak: 2 };

function label(s, i) {
  let m = s.mods[i];
  if (!m) return "an unknown mod";
  return '"' + m.name + '"' + (m.pos ? " (position " + m.pos + ")" : "");
}
function list(s, ids, word = "and") {
  let names = [...new Set(ids)].slice(0, 4).map((i) => label(s, i));
  if (names.length < 2) return names[0] || "";
  return names.slice(0, -1).join(", ") + " " + word + " " + names.at(-1);
}
function state(m) {
  if (!m || m.missing) return "Missing";
  if (m.enabled === false) return "Disabled";
  return m.enabled ? "Enabled" : "Unknown";
}
// Exact plugin lookup by filename, the identity Skyrim and Fallout 4 use for masters.
function plugin(s, name) {
  let x = lower(name.trim());
  return s.mods.findIndex(
    (m) => lower(m.name || "") === x || (m.alias || []).includes(x),
  );
}
function providers(s, term) {
  let rows = (s.owners?.[term] || []).filter(
    (x) => x.role === "definition" || x.role === "file",
  );
  return [...new Set(rows.map((x) => x.i))];
}
function result(kind, action, targets, basis, strength) {
  return {
    action,
    fix: { kind, targets: [...new Set(targets)], basis, strength },
  };
}

function masters(msg, s) {
  let name;
  for (let re of masterMissing) if ((name = msg.match(re)?.[1])) break;
  if (!name) return null;
  name = name.trim();
  let dependants = [...msg.matchAll(pluginName)]
    .map((x) => x[1])
    .filter((x) => lower(x) !== lower(name))
    .map((x) => plugin(s, x))
    .filter((i) => i >= 0);
  let who = dependants.length ? list(s, dependants) : "the plugin named here";
  let i = plugin(s, name),
    m = s.mods[i];
  if (i < 0 || m.missing)
    return result(
      "install",
      "Install " +
        name +
        ", which " +
        who +
        " lists as a master, or disable " +
        who +
        ". Check whether the master belongs to a DLC or Creation Club item you do not own.",
      dependants,
      "Master " + name + " is not in the scanned plugin list.",
      dependants.length ? "Strong" : "Moderate",
    );
  if (m.enabled === false)
    return result(
      "enable",
      "Enable " + label(s, i) + " and keep it above " + who + ".",
      [i, ...dependants],
      "The master is installed but disabled.",
      "Strong",
    );
  let late = dependants.filter((d) => s.mods[d].pos && m.pos > s.mods[d].pos);
  if (late.length)
    return result(
      "order",
      "Move " + label(s, i) + " above " + list(s, late) + ".",
      [i, ...late],
      "The master loads after a plugin that depends on it.",
      "Strong",
    );
  return result(
    "inspect",
    label(s, i) +
      " is installed and enabled. Check that the game reads the same plugins list, then confirm the file is not empty or renamed.",
    [i, ...dependants],
    "The master is present in the scan.",
    "Moderate",
  );
}

function missingTerm(msg, group, s) {
  let matches = group.matches.filter((x) => !x.role.startsWith("stack "));
  let terms = [
    ...new Set(
      matches
        .filter((x) => ["definition", "reference", "file"].includes(x.role))
        .map((x) => x.term),
    ),
  ];
  let dll = msg.match(assembly)?.[1];
  if (dll) terms.unshift(lower(dll) + ".dll");
  for (let term of terms) {
    let defs = providers(s, term),
      refs = [
        ...new Set(
          (s.owners?.[term] || [])
            .filter((x) => x.role === "reference")
            .map((x) => x.i),
        ),
      ].filter((i) => loaded.has(state(s.mods[i])));
    let active = defs.filter((i) => loaded.has(state(s.mods[i]))),
      inactive = defs.filter((i) => !loaded.has(state(s.mods[i])));
    let covering = matches
      .filter((x) => x.role === "covers indexed definition")
      .map((x) => x.i);
    let users = refs.length ? list(s, refs) : "";
    if (!active.length && inactive.length) {
      let gone = inactive.filter((i) => state(s.mods[i]) === "Missing");
      let off = inactive.filter((i) => state(s.mods[i]) === "Disabled");
      return result(
        off.length ? "enable" : "install",
        (off.length
          ? "Enable " + list(s, off, "or")
          : "Reinstall " + list(s, gone, "or")) +
          ", which defines " +
          term +
          (users ? " used by " + users : "") +
          (users ? ", or disable " + users : "") +
          ".",
        [...inactive, ...refs],
        term + " is defined only by mods that are not loaded.",
        "Strong",
      );
    }
    if (covering.length)
      return result(
        "order",
        label(s, covering[0]) +
          " replaces the folder that held " +
          term +
          ". Add or move a mod that restores " +
          term +
          " below it" +
          (users ? ", or disable " + users : "") +
          ".",
        [covering[0], ...refs],
        "A replace_path removes the base definition.",
        "Strong",
      );
    if (active.length) {
      let where = (s.owners?.[term] || []).find(
        (x) => active.includes(x.i) && x.role === "definition",
      );
      if (!where)
        return result(
          "inspect",
          list(s, active) +
            (active.length > 1 ? " ship " : " ships ") +
            term +
            " and " +
            (active.length > 1 ? "are" : "is") +
            " loaded. Check the letter case of the requested path, that the file is not empty, and whether the game reads it from this folder.",
          [...active, ...refs],
          term +
            " exists in a loaded mod, so the lookup failed for another reason.",
          "Moderate",
        );
      return result(
        "inspect",
        label(s, active[0]) +
          " is loaded and defines " +
          term +
          (where?.file
            ? " in " + where.file + (where.line ? " line " + where.line : "")
            : "") +
          ". Check for a syntax error above that definition, a version folder the game skips, or a later mod that removes it." +
          (active.length > 1
            ? " " +
              list(s, active) +
              " all define it, so the surviving copy may differ."
            : ""),
        [...active, ...refs],
        term +
          " has a loaded definition, so the lookup failed for another reason.",
        "Moderate",
      );
    }
    if (refs.length && (s.owners?.[term] || []).length)
      return result(
        "requirement",
        "No scanned mod defines " +
          term +
          ". " +
          users +
          " uses it, so check its requirements, DLC and supported game version, or update it.",
        refs,
        term + " is referenced but never defined in the scan.",
        "Moderate",
      );
  }
  return null;
}

function duplicates(group, s) {
  let byTerm = new Map();
  for (let x of group.matches)
    if (x.role === "definition" && loaded.has(x.activation))
      byTerm.set(x.term, [...(byTerm.get(x.term) || []), x.i]);
  let single = null;
  for (let [term, ids] of byTerm) {
    ids = [...new Set(ids)];
    if (ids.length < 2) {
      single ??= [term, ids[0]];
      continue;
    }
    let sorted = ids.slice().sort((a, b) => s.mods[a].pos - s.mods[b].pos);
    return result(
      "choose",
      list(s, sorted) +
        (sorted.length > 2 ? " all define " : " both define ") +
        term +
        ". Keep one of them, or add a compatibility patch that merges both and load it last.",
      sorted,
      "More than one loaded mod defines the same identifier.",
      "Moderate",
    );
  }
  if (single) {
    let [term, i] = single,
      where = (s.owners?.[term] || []).filter(
        (x) => x.i === i && x.role === "definition",
      );
    return result(
      "inspect",
      "Only " +
        label(s, i) +
        " defines " +
        term +
        " among the scanned mods" +
        (where.length > 1
          ? ", and it does so " +
            where.length +
            " times (" +
            [...new Set(where.map((x) => x.file))].slice(0, 3).join(", ") +
            "). Remove the extra copy or report it to the author."
          : ", so the other copy is likely in the base game or a DLC. Check whether the mod expects to replace that file."),
      [i],
      "One loaded mod defines this identifier.",
      "Weak",
    );
  }
  return null;
}

// The mod that the line names directly, by prefix, Workshop ID, or a unique loaded definition.
function reporter(group) {
  let best = group.matches
    .filter(
      (x) =>
        loaded.has(x.activation) &&
        (x.strength === "Strong" ||
          ["log prefix", "Workshop ID", "mod identifier"].includes(x.role)),
    )
    .sort((a, b) => order[a.strength] - order[b.strength]);
  return best[0];
}

function advise(group, s) {
  let msg = group.key || "";
  let out = masters(msg, s);
  if (!out && patching.test(msg)) {
    let x = reporter(group),
      stacked = group.matches.find(
        (y) => y.role.startsWith("stack") && loaded.has(y.activation),
      );
    let who = x || stacked;
    if (who)
      out = result(
        "update",
        "Update " +
          label(s, who.i) +
          ", then test it alone with its requirements. A patch failure often means another mod already changed the same method, or this game version moved it.",
        [who.i],
        "The patch failure names this mod.",
        x ? "Moderate" : "Weak",
      );
  }
  if (!out && version.test(msg)) {
    let x = reporter(group),
      d = group.matches.find((y) => y.role === "launcher descriptor");
    // CK3 reads every descriptor in mod/ at start-up, enabled or not.
    if (!x && d && !loaded.has(d.activation))
      out = result(
        "ignore",
        "This is the descriptor of " +
          label(s, d.i) +
          ", which is " +
          d.activation.toLowerCase() +
          ". The game checks every descriptor at start-up, so the message is harmless while it stays off. Update or unsubscribe from it to silence it.",
        [d.i],
        "The message names this mod's launcher descriptor.",
        "Strong",
      );
    if (x)
      out = result(
        "update",
        "Update " +
          label(s, x.i) +
          (s.mods[x.i]?.supported
            ? ", which declares support for " + s.mods[x.i].supported
            : "") +
          ", or run the game version it was built for.",
        [x.i],
        "The message reports a version mismatch for this mod.",
        "Moderate",
      );
  }
  if (!out && duplicate.test(msg)) out = duplicates(group, s);
  if (!out && missing.test(msg) && !scope.test(msg))
    out = missingTerm(msg, group, s);
  if (!out) {
    let x = reporter(group);
    if (x && group.severity !== "Low")
      out = result(
        "inspect",
        "Start with " +
          label(s, x.i) +
          ", which the message names through " +
          x.role +
          " " +
          x.term +
          ". " +
          group.action,
        [x.i],
        "Direct match in the message. The named mod may be a victim.",
        "Weak",
      );
  }
  if (!out) return group;
  group.guidance = group.action;
  group.action = out.action;
  group.fix = out.fix;
  return group;
}

module.exports = { advise };
