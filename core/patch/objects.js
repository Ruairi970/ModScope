// Object-level conflicts in Crusader Kings III: the same trait, building, event,
// scripted trigger or define written by several enabled mods in files with
// DIFFERENT names. The game does not merge them: per type, one definition wins
// (ck3rules.js), chosen by the load order of the files' paths across the game
// and every mod, not by playset order alone [tiger fileset.rs, db.rs].
//
// For every such conflict this module works out which definition the game
// actually uses (interpretation), and, where the type is last-wins and a
// definition can be re-declared on its own, plans an operation that ships ONE
// definition in a patch file named to load after every other file in that
// folder. That definition is:
//   - a recursive three-way merge of every mod's copy against the common
//     original (the game's own definition, or a parent mod every copy requires),
//     when the mods changed different fields (deep.js), or
//   - the one changed copy, when only one mod changed it from the original but a
//     later file shadows it with an unchanged copy, or
//   - the copy the user picks (Assisted) when changes overlap.
// The patch never adds a definition for a type whose copies combine or
// duplicate (on_actions, title and province history, characters in 1.19), or
// whose names nest other objects (landed titles, genes): those are reported.
const fs = require("fs"),
  p = require("path");
const ck3 = require("../ck3");
const deep = require("./deep");
const { readText } = require("./encoding");
const { precedence, replaces, compareLoad } = require("./ck3rules");
const compatch = require("./compatch");
const { resolveCase, walk } = require("./util");

const PATCH = "zzzz_modscope_patch.txt";
const MAX_FILE = 4194304;
const lower = (x) => String(x).toLowerCase();

// The folder an object type is defined in, from core/ck3.js.
function rootOf(path) {
  let best = null;
  for (let k of Object.keys(ck3.folders))
    if (path.startsWith(k + "/") && (!best || k.length > best.length)) best = k;
  return best;
}
// A compatibility patch ModScope built earlier is replaced by the new one, so
// its copies are neither inputs nor files to sort after.
const ours = (m) => {
  try {
    return fs.existsSync(p.join(m.path, "modscope-patch.json"));
  } catch {
    return false;
  }
};
function enabled(s) {
  return s.mods
    .map((m, i) => ({ m, i }))
    .filter(
      ({ m }) =>
        m.enabled === true && m.pos && !m.missing && m.path && !ours(m),
    )
    .sort((a, b) => a.m.pos - b.m.pos);
}
// Does a mod copy (or replace_path) hide the game's file at `path`?
function hidden(s, path) {
  for (let { m } of enabled(s)) {
    if (replaces(m.replace, path)) return true;
    if (fs.existsSync(p.join(m.path, ...path.split("/")))) return true;
  }
  return false;
}
// Every file name the game reads in `root`, from the game and enabled mods.
function filesIn(s, root) {
  let out = new Set();
  const add = (dir) => {
    if (!dir || !fs.existsSync(dir)) return;
    try {
      for (let [f] of walk(dir))
        out.add(
          root + "/" + p.relative(dir, f).split(p.sep).join("/").toLowerCase(),
        );
    } catch {}
  };
  if (s.vanilla) add(p.join(s.vanilla, ...root.split("/")));
  for (let { m } of enabled(s)) add(p.join(m.path, ...root.split("/")));
  return [...out];
}
// A file name that loads after every file in `root` [tiger fileset.rs order].
function lastName(s, root, mine = new Set(), name = PATCH) {
  let names = filesIn(s, root).filter((x) => !mine.has(x));
  for (let n = 0; n < 8; n++) {
    let full = root + "/" + name;
    if (names.every((x) => compareLoad(x, full) < 0)) return full;
    name = "~" + name;
  }
  throw Error("No file name loads after every file in " + root);
}
// Parse a file once per plan.
function reader() {
  let cache = new Map();
  return function parse(file, path) {
    let k = file + "|" + path;
    if (!cache.has(k)) {
      let r;
      try {
        let { text, bom } = readText(file, path, MAX_FILE);
        r = { items: deep.tree(text), text, bom };
      } catch (e) {
        r = { error: e.message };
      }
      cache.set(k, r);
    }
    return cache.get(k);
  };
}
// The definition `name` in a parsed file (the last one, as the game keeps).
// Defines are NAMESPACE.KEY.
function find(parsed, name, defines) {
  if (!parsed?.items) return null;
  let hit = null;
  if (defines) {
    let [ns, key] = name.split("/");
    for (let x of parsed.items)
      if (x.block && lower(x.key) === ns)
        for (let c of x.children)
          if (c.key != null && lower(c.key) === key)
            hit = { item: c, ns: x.key };
    return hit;
  }
  for (let x of parsed.items)
    if (x.key != null && lower(x.key) === name) hit = { item: x };
  return hit;
}
// @variables a definition uses, with their values in its file.
function vars(parsed, item) {
  let toks = deep.tokens(item.src, item.start, item.end).map((t) => t[0]);
  // Inline maths (@[ a * 2 ]) names variables without their @: keep them all.
  let maths = toks.some((t) => t.startsWith("@["));
  let used = new Set(
    toks.map((t) => t.match(/^@([A-Za-z_][\w]*)/)?.[1]).filter(Boolean),
  );
  let out = new Map();
  for (let x of parsed.items)
    if (x.key?.startsWith("@") && (maths || used.has(x.key.slice(1))))
      out.set(x.key, { norm: x.norm, text: x.src.slice(x.start, x.end) });
  let missing = [...used].filter((v) => !out.has("@" + v));
  return { map: out, missing };
}
// The game's own definitions of wanted names under `root`, by name.
function vanillaIndex(s, root, wanted, parse, defines) {
  let out = new Map();
  if (!s.vanilla) return out;
  let dir = p.join(s.vanilla, ...root.split("/"));
  if (!fs.existsSync(dir)) return out;
  let probe = [...wanted].map((w) => (defines ? w.split("/")[1] : w));
  for (let [f, st] of walk(dir)) {
    if (!/\.txt$/i.test(f) || st.size > MAX_FILE) continue;
    let rel = root + "/" + p.relative(dir, f).split(p.sep).join("/");
    let path = rel.toLowerCase();
    // events/ is not recursive [tiger item.rs: only common/ is].
    if (
      !root.startsWith("common/") &&
      path.split("/").length > root.split("/").length + 1
    )
      continue;
    let low;
    try {
      low = fs.readFileSync(f, "latin1").toLowerCase();
    } catch {
      continue;
    }
    if (!probe.some((w) => low.includes(w))) continue;
    if (hidden(s, path)) continue;
    let parsed = parse(f, path);
    for (let w of wanted) {
      let hit = find(parsed, w, defines);
      if (hit) out.set(w, { vanilla: true, path, file: f, ...hit, parsed });
    }
  }
  return out;
}
const TITLE = /^(Competing|Explicit priority override) (?:(\w+) • )?(.+)$/;
// Interpretation and operations for every cross-file object conflict.
// taken: Set of "path" for files a same-path merge rewrites; their keys are
// left to that merge.
function plan(s, taken, input, opts = {}) {
  let parse = reader(),
    rows = [],
    ops = [],
    report = [],
    groups = new Map();
  for (let f of s.findings || []) {
    if (f.category !== "Definitions") continue;
    let t = String(f.title).match(TITLE);
    if (!t) continue;
    let live = (f.details || []).filter(
      (d) =>
        d.i != null &&
        d.file &&
        !String(d.file).includes("!") &&
        s.mods[d.i]?.enabled === true &&
        s.mods[d.i].pos &&
        !ours(s.mods[d.i]),
    );
    if (!live.length) continue;
    let full = String(live[0].key || ""),
      type = full.split("/")[0],
      name = full.slice(type.length + 1);
    if (!name || type === "loc" || type === "syntax") continue;
    let root = rootOf(lower(live[0].file));
    if (!root) continue;
    let k = root + "|" + name;
    if (!groups.has(k))
      groups.set(k, { root, type, name, live, finding: f.id });
  }
  // One vanilla pass per folder.
  let byRoot = new Map();
  for (let g of groups.values()) {
    if (!byRoot.has(g.root)) byRoot.set(g.root, new Set());
    byRoot.get(g.root).add(g.name);
  }
  let vanilla = new Map();
  for (let [root, names] of byRoot) {
    let rule = precedence(root + "/x.txt", s.version);
    try {
      vanilla.set(
        root,
        rule.object
          ? vanillaIndex(s, root, names, parse, rule.object === "defines")
          : new Map(),
      );
    } catch (e) {
      vanilla.set(root, new Map());
    }
  }
  let mine = new Set(),
    names = new Map();
  for (let g of [...groups.values()].sort((a, b) =>
    (a.root + a.name).localeCompare(b.root + b.name),
  )) {
    let rule = precedence(g.root + "/x.txt", s.version),
      defines = rule.object === "defines";
    // Definitions in load order: path order, then position in the file.
    let defs = g.live
      .map((d) => ({
        i: d.i,
        mod: s.mods[d.i],
        path: lower(d.file),
        line: d.line || 0,
      }))
      .sort((a, b) => compareLoad(a.path, b.path) || a.line - b.line);
    let van = vanilla.get(g.root)?.get(g.name) || null;
    let order = van
      ? [
          ...defs,
          { i: null, mod: null, path: van.path, line: 0, vanilla: true },
        ].sort((a, b) => compareLoad(a.path, b.path) || a.line - b.line)
      : defs;
    let winner =
      rule.rule === "First wins"
        ? order[0]
        : rule.rule === "Last wins"
          ? order.at(-1)
          : null;
    let label = (d) =>
      (d.vanilla ? "the game" : d.mod.name) + " (" + d.path + ")";
    let row = {
      type: g.type,
      key: g.name,
      root: g.root,
      rule: rule.rule,
      detail: rule.detail,
      winner: winner ? label(winner) : null,
      defs: order.map(label),
      patch: null,
      note: "",
    };
    rows.push(row);
    const skip = (reason, tier = "Report only") => {
      row.note = reason;
      report.push({
        target: g.type + " " + g.name,
        tier,
        reason,
        finding: g.finding,
      });
    };
    if (!rule.object) {
      skip(
        rule.detail + (winner ? " The game uses " + label(winner) + "." : ""),
      );
      continue;
    }
    if (new Set(defs.map((d) => d.i)).size < 2) {
      skip(
        "Only one mod defines it more than once; that mod decides.",
        "Resolved",
      );
      continue;
    }
    if (defs.some((d) => taken.has(d.path))) {
      skip(
        "A same-path merge in this plan rewrites one of its files, so the object is left to that merge. Plan again after building it to patch the rest.",
      );
      continue;
    }
    // Read every copy.
    let loaded = [];
    let failed = null;
    for (let d of defs) {
      try {
        let file = resolveCase(d.mod.path, d.path);
        let parsed = parse(file, d.path);
        if (parsed.error) throw Error(parsed.error);
        let hit = find(parsed, g.name, defines);
        if (!hit) throw Error("definition not found in " + d.path);
        loaded.push({ ...d, file, parsed, ...hit });
      } catch (e) {
        failed = e.message;
        break;
      }
    }
    if (failed) {
      skip("Could not read safely: " + failed);
      continue;
    }
    // One definition per mod: the last one that mod loads.
    let perMod = new Map();
    for (let x of loaded) perMod.set(x.i, x);
    let copies = [...perMod.values()].sort(
      (a, b) => compareLoad(a.path, b.path) || a.line - b.line,
    );
    let last = winner?.vanilla
      ? null
      : copies.find((x) => x.path === winner.path && x.i === winner.i) ||
        copies.at(-1);
    // A compatch that loads last and supersedes every other copy decides.
    if (last && !winner.vanilla) {
      let others = copies.filter((x) => x.i !== last.i);
      let why = others.map((x) => compatch.basis(s.mods, last.i, x.i));
      if (why.every(Boolean)) {
        skip(
          last.mod.name +
            " supplies the definition the game uses and supersedes the other copies (" +
            why.map((w) => w.why).join("; ") +
            ").",
          "Resolved",
        );
        continue;
      }
    }
    // The common original: the game's own definition, else a parent mod that
    // every other copy's mod requires.
    let base = null,
      basis = null;
    if (van) {
      base = van;
      basis = "the game's own definition in " + van.path;
    } else {
      let parent = copies.find((c) =>
        copies.every(
          (x) => x.i === c.i || (s.mods[x.i].needs || []).includes(c.i),
        ),
      );
      if (parent) {
        base = parent;
        basis =
          parent.mod.name +
          "'s definition, which every other copy's mod requires";
      }
    }
    let providers = copies;
    let textOf = (x) => x.item.src.slice(x.item.start, x.item.end);
    let current = winner.vanilla ? van : last;
    let merged = deep.merge3(
      base ? textOf(base) : null,
      providers.map((x) => ({ mod: x.mod.id, text: textOf(x) })),
    );
    let warnings = [],
      entry;
    let realKey = defines
      ? current.ns + "." + current.item.key
      : current.item.key;
    if (merged.ok) {
      if (merged.value.norm === current.item.norm) {
        skip(
          "The definition the game uses (" +
            label(winner) +
            ") already contains every mod's change" +
            (basis ? ", compared with " + basis : "") +
            ".",
          "Resolved",
        );
        continue;
      }
      let kinds = new Set(merged.changes.map((c) => c.mods.join(",")));
      entry = {
        key: realKey,
        state: kinds.size > 1 ? "merged" : "single",
        base: base ? { text: textOf(base), norm: base.item.norm } : null,
        value: merged.value,
        changes: merged.changes,
        options: [],
      };
      warnings.push(...merged.notes);
    } else {
      // Overlapping changes: the user picks the copy the patch ships.
      let groupsBy = new Map();
      for (let x of copies) {
        let n = x.item.norm;
        if (!groupsBy.has(n))
          groupsBy.set(n, { value: { text: textOf(x), norm: n }, mods: [] });
        groupsBy.get(n).mods.push(x.mod.id);
      }
      let options = [...groupsBy.values()];
      if (current && !winner.vanilla)
        for (let o of options)
          if (o.value.norm === current.item.norm) o.current = true;
      entry = {
        key: realKey,
        state: "conflict",
        base: base ? { text: textOf(base), norm: base.item.norm } : null,
        options,
        why: merged.reason,
      };
      if (options.length < 2 && !base) {
        skip("Every mod ships the same definition.", "Resolved");
        continue;
      }
    }
    // @variables the copied text uses must be defined in the patch file too.
    let at = new Map(),
      clash = null;
    for (let x of copies) {
      let v = vars(x.parsed, x.item);
      if (v.missing.length)
        clash = "uses @" + v.missing[0] + ", defined elsewhere";
      for (let [k2, val] of v.map) {
        if (at.has(k2) && at.get(k2).norm !== val.norm)
          clash = "uses " + k2 + " with different values in different mods";
        at.set(k2, val);
      }
    }
    if (base?.parsed) {
      let v = vars(base.parsed, base.item);
      for (let [k2, val] of v.map) if (!at.has(k2)) at.set(k2, val);
    }
    // Event files can declare file-local scripted triggers and effects
    // (`scripted_trigger name = { }`) [tiger data/events.rs]; an event that
    // uses one cannot be moved to another file.
    for (let x of copies) {
      let local = new Set();
      x.parsed.items.forEach((it, n) => {
        if (it.key == null && /^scripted_(trigger|effect)$/.test(it.norm))
          if (x.parsed.items[n + 1]?.key) local.add(x.parsed.items[n + 1].key);
      });
      if (!local.size) continue;
      let used = deep
        .tokens(x.item.src, x.item.start, x.item.end)
        .find((t) => local.has(t[0]));
      if (used)
        clash =
          "uses " +
          used[0] +
          ", a scripted trigger or effect local to " +
          x.path;
    }
    if (clash) {
      skip("The definition " + clash + ", so it cannot be copied on its own.");
      continue;
    }
    let ns = g.type === "event" ? g.name.split(".")[0] : null;
    if (g.type === "event" && !/^[\w-]+$/.test(ns || "")) {
      skip("Event ID without a namespace.");
      continue;
    }
    let out;
    try {
      out = names.get(g.root) || lastName(s, g.root, mine);
    } catch (e) {
      skip(e.message);
      continue;
    }
    names.set(g.root, out);
    mine.add(out);
    let inputs = copies.map((x) => input(s, x.i, x.file));
    let open = entry.state === "conflict";
    row.patch = out;
    ops.push({
      kind: "ck3.object",
      target: "object/" + g.type + "/" + g.name,
      title: g.type + " " + realKey,
      out,
      inputs,
      base: base?.vanilla
        ? {
            file: base.file,
            h: require("./util").sha(fs.readFileSync(base.file)),
          }
        : null,
      entries: [entry],
      warnings,
      tier: open || warnings.length ? "Assisted" : "Safe",
      meta: {
        root: g.root,
        type: g.type,
        name: g.name,
        defines,
        ns: defines ? current.ns : null,
        namespace: ns,
        vars: [...at.values()],
        paths: defs.map((d) => d.path),
        baseMod: base && !base.vanilla ? base.mod.id : null,
      },
      winner: label(winner),
      reason:
        "Defined by " +
        copies.map((x) => x.mod.name).join(", ") +
        " in different files. " +
        rule.detail +
        " The game uses " +
        label(winner) +
        " now. " +
        (entry.state === "merged"
          ? "Each mod changed different fields of " +
            basis +
            ", so the patch combines them in " +
            out +
            ", which loads after every other file."
          : entry.state === "single"
            ? "Only one mod changed it from " +
              basis +
              "; the patch makes that change win from " +
              out +
              "."
            : base
              ? "The mods' changes overlap, compared with " +
                basis +
                " (" +
                merged.reason +
                "). Choose which definition the patch ships in " +
                out +
                "."
              : "The copies differ and no common original (the game's definition, or a parent mod every copy requires) shows who changed what. Choose which definition the patch ships in " +
                out +
                "."),
      rule: rule.detail,
    });
  }
  return { rows, ops, report };
}
// Localisation keys that several mods define in different files. The first
// definition loaded wins, unless a copy sits in a folder named replace, where
// the last one wins [tiger data/localization.rs, wiki Localization]. A submod or
// compatch that loads after its parent and redefines a key outside a replace
// folder therefore loses to the parent: the opposite of what it intends. For
// those keys, and only when the later mod requires (Strong) or names (Moderate)
// the winner, the patch ships the later mod's text in
// localization/replace/<language>/, which loads after every other replace file.
function locPlan(s, input) {
  let rows = [],
    byLang = new Map(),
    cache = new Map();
  const ck3p = require("./ck3");
  const entriesOf = (i, path) => {
    let k = i + "|" + path;
    if (!cache.has(k))
      try {
        let file = resolveCase(s.mods[i].path, path);
        let { text } = readText(file, path, MAX_FILE);
        cache.set(k, { file, ...ck3p.entries(path, text, file) });
      } catch {
        cache.set(k, null);
      }
    return cache.get(k);
  };
  for (let f of s.findings || []) {
    if (f.category !== "Definitions" || !/localisation • /.test(f.title))
      continue;
    let live = (f.details || []).filter(
      (d) =>
        d.i != null &&
        d.file &&
        !String(d.file).includes("!") &&
        s.mods[d.i]?.enabled === true &&
        s.mods[d.i].pos &&
        !ours(s.mods[d.i]),
    );
    if (live.length < 2) continue;
    let [, lang, ...rest] = String(live[0].key).split("/"),
      key = rest.join("/");
    let defs = live
      .map((d) => ({
        i: d.i,
        mod: s.mods[d.i],
        path: lower(d.file),
        line: d.line || 0,
      }))
      .sort((a, b) => compareLoad(a.path, b.path) || a.line - b.line);
    let repl = defs.filter((d) => /(^|\/)replace\//.test(d.path));
    let winner = repl.length ? repl.at(-1) : defs[0];
    let row = {
      type: "loc",
      key: lang + "/" + key,
      root: "localization",
      rule: repl.length ? "Last wins (replace folder)" : "First wins",
      detail: precedence(
        repl.length ? "localization/replace/x" : "localization/x",
      ).detail,
      winner: winner.mod.name + " (" + winner.path + ")",
      defs: defs.map((d) => d.mod.name + " (" + d.path + ")"),
      patch: null,
      note: "",
    };
    rows.push(row);
    if (repl.length) continue;
    // A later mod that supersedes the winner meant its text to show.
    let later = defs
      .filter((d) => d.i !== winner.i && d.mod.pos > winner.mod.pos)
      .map((d) => ({ d, b: compatch.basis(s.mods, d.i, winner.i) }))
      .filter((x) => x.b)
      .sort((a, b) => b.d.mod.pos - a.d.mod.pos)[0];
    if (!later) continue;
    let mine = entriesOf(later.d.i, later.d.path),
      theirs = entriesOf(winner.i, winner.path);
    let v = mine?.kind === "loc" && mine.map.get(lower(key)),
      w = theirs?.kind === "loc" && theirs.map.get(lower(key));
    if (!v || !w || v.norm === w.norm) continue;
    row.note =
      later.d.mod.name +
      " loads later but its text loses (first wins); " +
      later.b.why +
      ".";
    if (!byLang.has(lang)) byLang.set(lang, []);
    byLang.get(lang).push({
      key: lower(key),
      value: v,
      current: w,
      from: later.d,
      winner,
      basis: later.b,
      files: [
        { i: later.d.i, file: mine.file },
        { i: winner.i, file: theirs.file },
      ],
      row,
    });
  }
  let ops = [],
    mine = new Set();
  for (let [lang, list] of byLang) {
    let root = "localization/replace/" + lang,
      out;
    try {
      out = lastName(s, root, mine, "zzzz_modscope_patch_l_" + lang + ".yml");
    } catch {
      continue;
    }
    mine.add(out);
    for (let x of list) x.row.patch = out;
    let seen = new Set(),
      inputs = [];
    for (let x of list)
      for (let f of x.files) {
        let k = f.i + "|" + f.file;
        if (seen.has(k)) continue;
        seen.add(k);
        inputs.push(input(s, f.i, f.file));
      }
    let strong = list.every((x) => x.basis.strength === "Strong");
    ops.push({
      kind: "ck3.locreplace",
      target: "locreplace/" + lang,
      title: "Localisation (" + lang + ") where a submod's text loses",
      out,
      inputs,
      base: null,
      entries: list.map((x) => ({
        key: x.key,
        state: "single",
        base: null,
        value: x.value,
        current: x.current.text,
        options: [],
        changes: [
          {
            path: x.key,
            kind: "changed",
            mods: [x.from.mod.id],
          },
        ],
      })),
      warnings: strong
        ? []
        : [
            "Some of these mods are matched by name, not by a declared requirement. Check that the later mod's text is the one you want.",
          ],
      tier: "Assisted",
      meta: { lang, bom: true },
      reason:
        list.length +
        " localisation keys are defined by a mod and by a later mod that " +
        (strong ? "requires" : "requires or names") +
        " it, outside a replace folder. The first definition loaded wins, so the later mod's text does not show. The patch ships the later mod's text in " +
        out +
        ", which loads after every other replace file.",
      rule: precedence("localization/x").detail,
    });
  }
  return { rows, ops };
}
// Render one object patch file from its operations' chosen values.
// rows: [{ op, rows: [{ key, value }] }] for one output path.
function render(chosen, sources) {
  let head =
    "# Generated by ModScope Patch Builder. Definitions that several mods define\n" +
    "# in different files, combined or chosen during review. This file is named to\n" +
    "# load after every other file in its folder, so its definitions are the ones\n" +
    "# the game uses. From: " +
    sources.join(", ") +
    "\n# Remove the patch mod to return to the previous behaviour.\n";
  let first = chosen[0].op;
  let parts = [];
  let spaces = [
    ...new Set(chosen.map((c) => c.op.meta.namespace).filter(Boolean)),
  ];
  if (spaces.length)
    parts.push(spaces.map((n) => "namespace = " + n).join("\n"));
  let at = new Map();
  for (let c of chosen)
    for (let v of c.op.meta.vars || []) at.set(v.text.split(/\s*=/)[0], v);
  if (at.size) parts.push([...at.values()].map((v) => v.text).join("\n"));
  if (first.meta.defines) {
    let byNs = new Map();
    for (let c of chosen)
      for (let r of c.rows) {
        if (!byNs.has(c.op.meta.ns)) byNs.set(c.op.meta.ns, []);
        byNs.get(c.op.meta.ns).push(r.value.text);
      }
    for (let [ns, xs] of byNs)
      parts.push(ns + " = {\n\t" + xs.join("\n\t") + "\n}");
  } else for (let c of chosen) for (let r of c.rows) parts.push(r.value.text);
  return "\uFEFF" + head + "\n" + parts.join("\n\n") + "\n";
}
// Read back a written object file: name -> norm of the definition that wins
// inside it (defines: NAMESPACE/KEY lowercased).
function readBack(text, defines) {
  let items = deep.tree(text.replace(/^\uFEFF/, "")),
    out = new Map();
  for (let x of items) {
    if (x.key == null) throw Error("Value without a key");
    if (defines) {
      if (!x.block) throw Error("Define outside a namespace");
      for (let c of x.children) out.set(lower(x.key) + "/" + lower(c.key), c);
    } else if (!x.key.startsWith("@") && x.key !== "namespace")
      out.set(lower(x.key), x);
  }
  return out;
}
// A source copy's definition text, re-read from disk (for the coverage check).
// Parsed files, keyed by path, size and modification time, so a build that
// checks hundreds of objects from the same files parses each file once.
const parsedCache = new Map();
function sourceText(file, op) {
  let st = fs.statSync(file),
    k = file + "|" + st.size + "|" + st.mtimeMs;
  if (!parsedCache.has(k)) {
    if (parsedCache.size > 400) parsedCache.clear();
    let { text } = readText(file, op.meta.root + "/x.txt", MAX_FILE);
    parsedCache.set(k, { items: deep.tree(text) });
  }
  let hit = find(parsedCache.get(k), op.meta.name, op.meta.defines);
  return hit ? hit.item.src.slice(hit.item.start, hit.item.end) : null;
}
module.exports = {
  ours,
  plan,
  locPlan,
  render,
  readBack,
  sourceText,
  lastName,
  filesIn,
  rootOf,
  PATCH,
};
