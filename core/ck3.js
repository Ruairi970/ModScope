// CK3 loose script analysis. Evidence and version boundaries are in docs/Diagnostic-rules.md.
const fs = require("node:fs"),
  p = require("node:path"),
  sha256 = require("./sha256");
const { read, lower } = require("./discovery");
const AGOT = "2962333032",
  CORE = "3034473189";
const rules = [];
function requirement(mod, other, type = "requires") {
  rules.push({
    game: "1158310",
    mod,
    other,
    type,
    source: "https://steamcommunity.com/sharedfiles/filedetails/?id=" + mod,
    date: "2026-12-18",
    confidence: "Strong",
  });
}
for (const id of [CORE, "3254254511", "3573203384"]) requirement(id, AGOT);
for (const id of [
  "2950245430",
  "2962713441",
  "2963453899",
  "2995674648",
  "3101422928",
  "3412222811",
  "3459939229",
]) {
  requirement(id, AGOT);
  requirement(id, CORE);
}
requirement("3409168338", "2950245430", "after");
requirement("3573203384", "2964619813", "incompatible");

const folders = {
  events: "event",
  "common/traits": "trait",
  "common/scripted_triggers": "trigger",
  "common/scripted_effects": "effect",
  "common/culture/cultures": "culture",
  "common/religion/religions": "religion",
  "history/characters": "character",
  "common/landed_titles": "title",
  "common/on_action": "on_action",
  "common/defines": "define",
  "common/decisions": "decision",
  "common/modifiers": "modifier",
  "common/buildings": "building",
  "common/activities/activity_types": "activity",
  "common/laws": "law",
  "common/culture/innovations": "innovation",
  "common/script_values": "value",
  "common/scripted_modifiers": "scripted_modifier",
  "common/genes": "gene",
  // More last-wins database folders, so cross-file conflicts in them are
  // reported and can be patched (core/patch/objects.js) [tiger db.rs].
  "common/character_interactions": "interaction",
  "common/casus_belli_types": "casus_belli",
  "common/schemes/scheme_types": "scheme",
  "common/men_at_arms_types": "maa",
  "common/government_types": "government",
  "common/lifestyle_perks": "perk",
  "common/opinion_modifiers": "opinion_modifier",
  "common/important_actions": "important_action",
  "common/council_tasks": "council_task",
  "common/court_positions/types": "court_position",
  "common/nicknames": "nickname",
  "common/holdings": "holding",
  "common/factions": "faction",
  "common/dynasty_legacies": "legacy",
  "common/story_cycles": "story",
  "common/vassal_contracts": "vassal_contract",
  "common/game_rules": "game_rule",
};
const refTypes = new Map(
  Object.entries({
    culture: "culture",
    set_culture: "culture",
    religion: "religion",
    faith: "faith",
    set_faith: "faith",
    trait: "trait",
    has_trait: "trait",
    add_trait: "trait",
    remove_trait: "trait",
    father: "character",
    mother: "character",
    spouse: "character",
    trigger_event: "event",
    fire_on_action: "on_action",
    texture: "asset",
    icon: "asset",
    has_character_modifier: "modifier",
    add_character_modifier: "modifier",
    remove_character_modifier: "modifier",
  }),
);
// Same text as JSON.stringify(value, (k, v) => (k === "line" ? undefined : v)),
// several times faster. Values are strings or trees from formats.script(), whose
// nodes are always { k, op, v, line } with an integer line as the last key. A raw
// `,"line":` can only be that key, because quotes inside strings are escaped.
const json = (v) =>
  typeof v === "string"
    ? JSON.stringify(v)
    : JSON.stringify(v).replace(/,"line":\d+\}/g, "}");
function record(key, value, line, kind = "record", extra = {}) {
  const str = json(value);
  return {
    ck3: true,
    key: lower(key),
    kind,
    line,
    val: sha256(str),
    sample: str.slice(0, 260),
    ...extra,
  };
}
function folder(path) {
  for (let key in folders) if (path.startsWith(key + "/")) return folders[key];
}
function syntax(text) {
  let braces = 0,
    line = 1,
    quote = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "\n") line++;
    if (quote) {
      if (c === '"') quote = 0;
      else if (c === "\\") i++;
      continue;
    }
    if (c === "#") {
      let pos = text.indexOf("\n", i);
      if (pos < 0) break;
      i = pos - 1;
      continue;
    }
    if (c === '"') quote = line;
    if (c === "{") {
      if (++braces > 100) throw Error("Script depth limit");
    }
    if (c === "}" && --braces < 0) return ["Unexpected closing brace", line];
  }
  if (quote) return ["Unclosed quoted string", quote];
  if (braces) return ["Unclosed block at end of file", line];
}
function definitions(path, text, base = false) {
  const out = [];
  if (path.startsWith("localization/") && path.endsWith(".yml")) {
    let lang;
    text.split(/\r?\n/).forEach((line, i) => {
      const header = line.match(/^\s*l_(\w+):\s*(?:#.*)?$/);
      if (header) {
        lang = header[1];
        return;
      }
      const m = line.match(/^\s*([\w.-]+):\d*\s+("(?:[^"\\]|\\.)*")/);
      if (m && lang) out.push(record("loc/" + lang + "/" + m[1], m[2], i + 1));
    });
    return out;
  }
  if (
    !path.endsWith(".txt") ||
    !/^(common|events|history|decisions)\//.test(path)
  )
    return out;
  let type = folder(path);
  let problem = syntax(text);
  if (problem)
    return [
      record("syntax/" + path, problem[0], problem[1], "syntax", {
        message: problem[0],
      }),
    ];
  let tree;
  try {
    tree = require("./formats").script(text);
  } catch (e) {
    if (/limit/i.test(e.message)) throw e;
    return [
      record(
        "syntax/" + path,
        e.message,
        Number(e.message.match(/\d+$/)?.[0]) || 1,
        "syntax",
        { message: e.message },
      ),
    ];
  }
  function reference(kind, key, n, heuristic = false) {
    if (
      base ||
      !kind ||
      typeof key !== "string" ||
      !/^[a-z0-9_.\/-]+$/i.test(key)
    )
      return;
    if (
      /^(yes|no|this|root|prev|from|none|null|random|default|current|true|false)$/i.test(
        key,
      )
    )
      return;
    if (kind === "asset" && !/^gfx\/[\w./-]+\.(dds|png|tga|mesh)$/i.test(key))
      return;
    if (kind === "event" && !/^[\w-]+\.\d+$/.test(key)) return;
    if (kind === "character" && !/^\d+$/.test(key)) return;
    if (kind === "title" && !/^[ekdcb]_\w+$/.test(key)) return;
    if (kind === "loc" && !/^[\w-]+\.[\w.-]+$/.test(key)) return;
    out.push(record(kind + "/" + key, n.k, n.line, "reference", { heuristic }));
  }
  function walk(nodes, depth, parent, owner) {
    for (let n of nodes) {
      let block = Array.isArray(n.v);
      if (
        !depth &&
        type &&
        n.k &&
        !n.k.startsWith("@") &&
        (block || type === "value")
      ) {
        if (type === "define" || type === "on_action") {
          if (block)
            for (let child of n.v)
              if (
                child.k &&
                (type === "define" || ["effect", "trigger"].includes(child.k))
              )
                out.push(
                  record(type + "/" + n.k + "/" + child.k, child.v, child.line),
                );
        } else if (
          type !== "title" &&
          (type !== "event" || /^[\w-]+\.\d+$/.test(n.k))
        ) {
          let priority = block
            ? n.v.find(
                (x) =>
                  x.k ===
                  (type === "event"
                    ? "id_override_priority"
                    : "history_override_priority"),
              )?.v
            : undefined;
          out.push(
            record(
              type + "/" + n.k,
              n.v,
              n.line,
              "record",
              priority === undefined ? {} : { priority: Number(priority) },
            ),
          );
        }
      }
      if (block && type === "title" && /^[ekdcb]_[\w-]+$/.test(n.k))
        out.push(record("title/" + n.k, n.v, n.line));
      if (
        type === "religion" &&
        depth === 2 &&
        parent === "faiths" &&
        n.k &&
        block
      )
        out.push(record("faith/" + n.k, n.v, n.line));
      if (
        depth &&
        /_(trigger|effect)$/i.test(n.k) &&
        ![
          "hidden_effect",
          "custom_tooltip_effect",
          "custom_description_trigger",
          "custom_description_effect",
          "custom_tooltip_trigger",
          "custom_tooltip",
          "custom_description",
          "scripted_effect",
          "scripted_trigger",
          "show_as_tooltip",
          "trigger_if",
          "has_trigger",
          "random_list_effect",
          "is_valid_trigger",
        ].includes(n.k)
      )
        reference(n.k.endsWith("_effect") ? "effect" : "trigger", n.k, n, true);
      if (!block) {
        let scoped = n.v.match(
          /^(title|culture|faith|religion|character|trait):([a-z0-9_-]+)$/i,
        );
        if (scoped) reference(scoped[1], scoped[2], n);
        else if (n.k === "id" && parent === "trigger_event")
          reference("event", n.v, n);
        else if (["title", "desc", "text"].includes(n.k))
          reference("loc", n.v, n, true);
        else reference(refTypes.get(n.k), n.v, n);
      }
      if (/^(title|character|culture|faith|religion):/.test(n.k))
        reference(...n.k.split(":").slice(0, 2), n);
      if (block) walk(n.v, depth + 1, n.k, owner || n.k);
    }
  }
  walk(tree, 0);
  return out;
}
function analyze({
  g,
  mods,
  a,
  defs,
  refs,
  issue,
  errors,
  files,
  progress,
  db,
}) {
  const load = mods.map((m) => m.enabled === true && !m.missing);
  const position = (i) => mods[i]?.pos ?? i + 1;
  const active = (entries) => entries.filter((x) => load[x.i]);
  const unique = (entries) => [...new Set(entries.map((x) => x.i))];
  const provider = db.prepare("select i,file from providers where path=?");
  const cache = new Map();
  function winner(path) {
    if (cache.has(path)) return cache.get(path);
    const rows = active(provider.all(path)).filter(
      (x) => !x.file.includes("!"),
    );
    const id = rows.sort((x, y) => position(y.i) - position(x.i))[0]?.i;
    cache.set(path, id);
    return id;
  }
  function visible(entries) {
    return entries.filter((x) => winner(x.file) === x.i);
  }
  const replacements = [];
  for (let i = 0; i < mods.length; i++) {
    if (!load[i]) continue;
    for (let dir of new Set(mods[i].replace || [])) {
      if (!dir || dir.includes("..") || /^[\\/]|:/.test(dir)) {
        issue(
          "Replacement",
          "Low",
          "Unverified replacement path • " + dir,
          [i],
          "Check relative directory names in descriptor.mod.",
          "descriptor.mod",
          "Weak",
        );
        continue;
      }
      replacements.push({ dir: dir + "/", i });
      issue(
        "Replacement",
        "Informational",
        "Vanilla directory replacement • " + dir,
        [i],
        "Normal for conversions. Check references to base content in this directory. Effects on other mods are unverified.",
        dir,
        "Strong",
      );
    }
  }
  const keyOf = (x) =>
    x.key.startsWith("loc/") ? "loc/" + x.key.split("/").at(-1) : x.key;
  const allRefs = refs.filter(
    (r) => r.ck3 && load[r.i] && winner(r.file) === r.i,
  );
  const wanted = new Set(allRefs.map((r) => r.key));
  const found = new Set(),
    removed = new Map();
  const recent = /^1\.(\d+)/.exec(g.version || "");
  for (let [key, group] of defs) {
    let entries = group.filter((x) => x.ck3);
    if (!entries.length) continue;
    let live = visible(entries);
    const target = keyOf(entries[0]);
    if (entries[0].kind === "syntax") {
      for (let entry of live) {
        const message =
          entry.message + " • " + entry.file + " line " + entry.line;
        mods[entry.i].partial = true;
        issue(
          "Syntax",
          "Moderate",
          message,
          [entry.i],
          "Inspect the quoted strings, braces and assignment at or before this line. Check the game error log for a matching parser message.",
          entry.file,
          "Strong",
          [entry],
        );
      }
      continue;
    }
    if (live.length) found.add(target);
    else if (wanted.has(target)) {
      const lost = active(entries).find((x) => winner(x.file) != null);
      if (lost)
        removed.set(target, {
          source: lost.file,
          provider: lost.i,
          by: winner(lost.file),
        });
    }
    if (live.length < 2) continue;
    const type = key.split("/")[0],
      same = new Set(live.map((x) => x.val)).size === 1;
    let severity = same || type === "loc" ? "Informational" : "Moderate",
      strength = "Moderate",
      title =
        (same ? "Matching " : "Competing ") +
        type +
        " • " +
        key.slice(key.indexOf("/") + 1);
    let action =
      "Compare full definitions and database_conflicts.log. Combining disjoint edits may require a patch. Moving mods alone may have no effect.";
    if (same) {
      strength = "Confirmed";
      action =
        "Parsed declarations match. Check for duplicate IDs in the engine log if a loader rejects repeated definitions.";
    } else if (type === "loc") {
      const marked = live.some((x) => x.file.includes("/replace/"));
      title =
        (marked ? "Replacement localisation" : "Shared localisation") +
        " • " +
        key.slice(4);
      action = marked
        ? "A replace folder signals intent. Check the displayed text for this language."
        : "Compare translations and check the localisation log. Use the documented replace folder for deliberate overrides.";
    } else if (type === "trigger" || type === "define" || type === "effect") {
      const names = live.map((x) => x.file).sort();
      const last = live.find((x) => x.file === names.at(-1));
      if (
        new Set(names).size === live.length &&
        new Set(names.map((x) => p.posix.dirname(x))).size === 1 &&
        names.every((x) => /^[a-z0-9_.\/-]+$/.test(x))
      ) {
        action =
          "Compare filenames in database_conflicts.log. " +
          (type === "effect"
            ? "If this script family uses last-file precedence, "
            : "Under ASCII filename precedence, ") +
          last.file +
          " from " +
          mods[last.i].name +
          " would supply the definition. Other bodies would be lost. Reordering different filenames alone may not change this.";
        if (type !== "effect") strength = "Strong";
      }
    } else if (type === "event" || type === "character") {
      let sorted = [...live].sort(
        (a, b) => (b.priority ?? 0) - (a.priority ?? 0),
      );
      if (
        recent &&
        +recent[1] >= 20 &&
        Number.isFinite(sorted[0].priority) &&
        sorted[0].priority > (sorted[1].priority ?? 0) &&
        sorted[0].priority > 0
      ) {
        severity = "Informational";
        title = "Explicit priority override • " + key;
        action =
          "Check the intended provider " +
          mods[sorted[0].i].name +
          " in database_conflicts.log. Priority support requires CK3 1.20 or later.";
      } else
        action =
          "Verify the duplicate ID in database_conflicts.log. Check the game version and explicit priority before changing order.";
    } else if (type === "on_action")
      action =
        "Multiple trigger or effect blocks can overwrite one another. Check the log and route additions through a separate on_action.";
    issue(
      "Definitions",
      severity,
      title,
      unique(live),
      action,
      live[0].file,
      strength,
      live,
    );
  }
  const needed = new Set(
    [...wanted].filter((k) => !found.has(k)).map((k) => k.split("/")[0]),
  );
  let n = 0;
  const vanilla = p.resolve(a.vanilla);
  const allow = (file) => {
    let root = vanilla;
    for (let component of file.split("/")) {
      if (!component || component === "." || component === "..") return false;
      root = p.join(root, component);
      try {
        if (fs.lstatSync(root).isSymbolicLink()) return false;
      } catch {
        return false;
      }
    }
    return true;
  };
  function base(key, path) {
    let by =
      winner(path) ??
      // replace_path covers that one folder, not the folders below it.
      replacements.find((r) => p.posix.dirname(path) + "/" === r.dir)?.i;
    if (by === undefined) found.add(key);
    else removed.set(key, { source: path, by, vanilla: true });
  }
  for (let [dir, kind] of Object.entries({ ...folders, localization: "loc" })) {
    if (!needed.has(kind) && !(kind === "religion" && needed.has("faith")))
      continue;
    if (!allow(dir)) continue;
    for (let [file, stat] of files(p.join(vanilla, dir), errors)) {
      if (!/\.(txt|yml)$/i.test(file)) continue;
      if (++n % 200 === 0) progress({ name: "Base references", count: n });
      let path = lower(p.relative(vanilla, file));
      if (stat.size > (g.limit || 1024) * 1024) {
        if (errors.length < 500) errors.push("Base size limit " + path);
        continue;
      }
      try {
        for (let entry of definitions(path, read(file), true)) {
          let key = keyOf(entry);
          if (entry.kind === "syntax") {
            if (errors.length < 500)
              errors.push("Base parse incomplete " + path);
          } else if (wanted.has(key)) base(key, path);
        }
      } catch (e) {
        if (errors.length < 500) errors.push(file + " " + e.message);
      }
    }
  }
  const missing = new Map();
  for (let r of allRefs) {
    let key = r.key;
    if (key.startsWith("asset/") && !found.has(key)) {
      let path = key.slice(6);
      if (winner(path) != null) found.add(key);
      else if (allow(path)) base(key, path);
    }
    if (found.has(key)) continue;
    let group = missing.get(key) || [];
    group.push(r);
    missing.set(key, group);
  }
  for (let [key, entries] of missing) {
    let lost = removed.get(key),
      ids = unique(entries);
    let [type, ...rest] = key.split("/"),
      target = rest.join("/");
    let title = "Unresolved " + type + " in index • " + target;
    let action =
      "Check DLC, enabled requirements and the error log. A partial or dynamic definition may be absent from this index.";
    if (lost) {
      title = "Reference after replacement • " + key;
      ids = [
        ...new Set([
          ...ids,
          lost.by,
          ...(lost.provider == null ? [] : [lost.provider]),
        ]),
      ];
      action =
        "The indexed " +
        (lost.vanilla ? "vanilla " : "") +
        "source " +
        lost.source +
        " is covered by " +
        mods[lost.by].name +
        ". Check for a conversion-specific patch or restored definition before changing playset order.";
    } else if (entries.every((x) => x.heuristic)) {
      action =
        "The name resembles a static " +
        type +
        " reference. Verify the exact key in game logs before acting. Built-in names and dynamically generated keys can match this pattern.";
    }
    issue(
      "References",
      lost ? "Moderate" : "Low",
      title,
      ids,
      action,
      entries[0].file,
      lost ? "Strong" : "Weak",
      entries
        .slice(0, 32)
        .map((e) => ({ ...e, occurrences: entries.length, removed: lost })),
    );
  }
}
module.exports = { definitions, analyze, rules, folders, syntax };
