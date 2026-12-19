const { lower } = require("./discovery"),
  sem = require("semver");
function validate(rules) {
  if (!Array.isArray(rules) || rules.length > 5000)
    throw Error("Expected rule array");
  let known = new Map();
  for (let r of rules) {
    if (
      !r ||
      !["string", "number"].includes(typeof r.game) ||
      !["string", "number"].includes(typeof r.mod) ||
      (r.type !== "message" &&
        !["string", "number"].includes(typeof r.other)) ||
      [r.action, r.source, r.range, r.gameRange, r.otherRange].some(
        (x) => x != null && typeof x !== "string",
      ) ||
      !r.game ||
      !r.mod ||
      (r.type === "message"
        ? typeof r.text !== "string" || !r.text.trim()
        : !r.other) ||
      ![
        "requires",
        "after",
        "before",
        "incompatible",
        "optional",
        "patch",
        "message",
      ].includes(r.type) ||
      [r.range, r.gameRange, r.otherRange].some((x) => x && !sem.validRange(x))
    )
      throw Error("Invalid rule " + JSON.stringify(r));
    let k = lower([r.game, r.mod, r.other, r.range, r.gameRange]),
      old = known.get(k);
    if (
      old?.some(
        (x) =>
          x !== r.type &&
          ((["before", "after"].includes(x) &&
            ["before", "after"].includes(r.type)) ||
            ([x, r.type].includes("incompatible") &&
              [x, r.type].includes("requires"))),
      )
    )
      throw Error("Contradictory rule " + k);
    known.set(k, [...(old || []), r.type]);
  }
  return rules;
}
function matches(version, range) {
  return (
    !range ||
    !!(
      sem.coerce(String(version)) &&
      sem.satisfies(sem.coerce(String(version)), range)
    )
  );
}
// Prefer a stable provider identity. A title is only a fallback when no ID matches.
function providers(mods) {
  let ids = new Map(),
    aliases = new Map();
  function add(table, key, i) {
    key = lower(key);
    if (!key) return;
    if (!table.has(key)) table.set(key, new Set());
    table.get(key).add(i);
  }
  mods.forEach((m, i) => {
    for (let key of [m.id, m.workshop, m.publishedId]) add(ids, key, i);
    for (let key of m.alias) add(aliases, key, i);
  });
  // Loose title match: "A Game of Thrones (AGOT)" finds "A Game of Thrones".
  // Used only when nothing matches exactly, and reported as a similar-name match.
  let loose = new Map();
  const fold = (x) =>
    lower(x)
      .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
      .replace(/[^a-z0-9+]+/g, " ")
      .trim();
  mods.forEach((m, i) => {
    for (let key of [m.name, ...m.alias]) {
      let k = fold(key || "");
      if (k.length >= 4) add(loose, k, i);
    }
  });
  const find = (name, strict = false) => [
    ...(ids.get(lower(name)) || (!strict && aliases.get(lower(name))) || []),
  ];
  find.loose = (name) => [...(loose.get(fold(name)) || [])];
  return find;
}
function cycleIn(next) {
  let done = new Set();
  for (let start = 0; start < next.length; start++) {
    if (done.has(start)) continue;
    let stack = [],
      path = new Map();
    function push(i) {
      path.set(i, stack.length);
      stack.push([i, next[i].values()]);
    }
    push(start);
    while (stack.length) {
      let [i, it] = stack.at(-1),
        x = it.next();
      if (x.done) {
        path.delete(i);
        done.add(i);
        stack.pop();
        continue;
      }
      if (path.has(x.value))
        return stack.slice(path.get(x.value)).map(([n]) => n);
      if (!done.has(x.value)) push(x.value);
    }
  }
  return [];
}
function arrange(mods, edges, pins, issue, invalid) {
  let next = mods.map(() => new Set()),
    prev = mods.map(() => new Set()),
    preview = [];
  function add({ from, to }) {
    next[from].add(to);
    prev[to].add(from);
  }
  let active = edges.filter((e) => mods[e.from].enabled && mods[e.to].enabled);
  for (let e of active) if (e.mandatory) add(e);
  let cycle = cycleIn(next);
  if (cycle.length) {
    let chain = [...cycle, cycle[0]].map((i) => mods[i].name).join(" → ");
    issue(
      "Order",
      "High",
      "Circular requirements • " + chain,
      cycle,
      "Resolve the contradictory requirements before moving mods.",
    );
    cycle.forEach((i) => invalid.add(i));
    return { result: null, preview: [chain] };
  }
  for (let e of active)
    if (!e.mandatory && !next[e.from].has(e.to)) {
      add(e);
      if (cycleIn(next).length) {
        next[e.from].delete(e.to);
        prev[e.to].delete(e.from);
        e.skipped = true;
        issue(
          "Order",
          "Low",
          "Contradictory ordering preference",
          [e.from, e.to],
          "Review this suggestion. Mandatory constraints take priority.",
          "",
          "Strong",
          [e],
        );
      }
    }
  let indices = mods.flatMap((m, i) => (m.enabled ? [i] : []));
  const pinned = indices.filter((i) => pins.has(mods[i].path));
  let result = mods.map((_, i) => i),
    remaining = new Set(indices);
  // Reserve enough earlier slots for prerequisites of each fixed-position node.
  const before = new Map();
  for (let id of pinned) {
    let set = new Set(prev[id]);
    for (let x of set) for (let y of prev[x]) set.add(y);
    before.set(id, set);
  }
  for (let slot of indices) {
    let pick;
    if (before.has(slot)) {
      if (!prev[slot].size) pick = slot;
    } else {
      let allowed = remaining;
      for (let [id, prereqs] of before)
        if (id > slot) {
          let must = [...prereqs].filter(
            (i) => remaining.has(i) && !before.has(i),
          );
          let space = indices.filter(
            (i) => i >= slot && i < id && !before.has(i),
          ).length;
          if (must.length >= space) {
            allowed = new Set(must);
            break;
          }
        }
      for (let i of remaining)
        if (allowed.has(i) && !prev[i].size && !before.has(i)) {
          pick = i;
          break;
        }
    }
    if (pick === undefined) {
      issue(
        "Order",
        "Moderate",
        "Pinned positions block this proposal",
        pinned,
        "Release a pin and recompute the checklist.",
      );
      return {
        result: null,
        preview: ["No proposal satisfies the current pins."],
      };
    }
    remaining.delete(pick);
    result[slot] = pick;
    for (let i of next[pick]) prev[i].delete(pick);
  }
  let pos = [];
  result.forEach((x, i) => (pos[x] = i));
  // One finding per pair, even when several rules (requires, loadAfter) ask
  // for the same order.
  let pairs = new Map();
  for (let e of active)
    if (!e.skipped && e.from > e.to) {
      let k = e.from + ">" + e.to;
      if (!pairs.has(k)) pairs.set(k, []);
      pairs.get(k).push(e);
    }
  for (let edges of pairs.values()) {
    let e = edges.find((x) => x.mandatory) || edges[0],
      a = mods[e.from],
      b = mods[e.to],
      why = [...new Set(edges.map((x) => x.policy + " • " + x.type))].join(
        "; ",
      );
    issue(
      "Order",
      e.mandatory ? "Moderate" : "Low",
      a.name + " should precede " + b.name,
      [e.from, e.to],
      "Preview the proposed order and test a duplicate playset. " + why,
      "",
      e.mandatory ? "Confirmed" : "Strong",
      edges,
    );
    preview.push(
      why +
        " • " +
        a.name +
        " before " +
        b.name +
        " (" +
        (pos[e.from] + 1) +
        " → " +
        (pos[e.to] + 1) +
        ")",
    );
  }
  if (!preview.length)
    preview.push(
      indices.length
        ? "No supported precedence changes for this enabled set."
        : "No enabled order established. Confirm the checklist first.",
    );
  return { result, preview };
}
function supported(version, range) {
  // Paradox descriptors write "v3.*" as often as "3.*".
  let parts = String(range).trim().replace(/^v/i, "").split("."),
    actual = String(version).trim().split(".");
  if (
    !parts.every((x) => /^(?:\d+|\*|x)$/i.test(x)) ||
    !actual.every((x) => /^\d+$/.test(x))
  )
    return null;
  return parts.every((x, i) => /^[x*]$/i.test(x) || actual[i] === x);
}
function graph(g, mods, issue) {
  let lookup = providers(mods),
    edges = [],
    invalid = new Set(),
    pins = new Set(g.pins || []);
  const personal = validate(g.rules || []),
    rules = [...(g.builtins || []), ...personal],
    seen = new Set(),
    notes = new Set();
  // Community rules (core/community.js) can number in the thousands, so they
  // are indexed by the mod they describe instead of scanned for every mod.
  const shared = new Map();
  for (let r of g.community || []) {
    if (String(r.game) !== g.id) continue;
    let k = lower(r.mod);
    if (!shared.has(k)) shared.set(k, []);
    shared.get(k).push(r);
  }
  const sharedFor = (m) => {
    let keys = new Set([m.id, m.workshop, m.publishedId].map(lower));
    keys.delete("");
    return [...keys].flatMap((k) => shared.get(k) || []);
  };
  // A local rule about a pair of mods replaces built-in and community rules
  // about the same pair.
  const own = new Set();
  for (let r of personal)
    if (r.type !== "message" && String(r.game) === g.id)
      for (let a of lookup(r.mod))
        for (let b of lookup(r.other)) own.add(a + "|" + b);
  mods.forEach((m) => {
    m.needs = [];
    m.dependants = [];
    m.patches = [];
    m.blockedBy = [];
  });
  for (let [i, m] of mods.entries()) {
    let key = lower(m.id),
      same = lookup(key).filter(
        (x) => lower(mods[x].id) === key && !mods[x].missing,
      );
    if (same.length > 1 && same[0] === i)
      issue(
        "Duplicate",
        same.filter((x) => mods[x].enabled).length > 1
          ? "Moderate"
          : "Informational",
        "Shared ID " + m.id,
        same,
        "Check which installation the launcher uses. Keep one provider active.",
      );
    if (m.missing || m.status === "Empty") {
      invalid.add(i);
      issue(
        "Dependency",
        m.enabled ? "High" : "Informational",
        m.missing ? "Missing installation" : "Empty mod folder",
        [i],
        "Verify the download and selected folder.",
        m.path,
      );
    }
    if (m.metadataState === "Invalid")
      issue(
        "Coverage",
        "Low",
        "Unreadable metadata • " + (m.metadataNote || m.name),
        [i],
        "Inspect the descriptor. Requirements may be incomplete.",
        m.path,
        "Strong",
      );
    if (
      g.version &&
      m.supported &&
      require("./games").paradox(g.id) &&
      supported(g.version, m.supported) === false
    )
      issue(
        "Version",
        "Low",
        "Declared support " + m.supported + " differs from " + g.version,
        [i],
        "Check the changelog. An older descriptor alone does not establish incompatibility.",
      );
    if (g.id === "400750" && sem.coerce(g.version || "")) {
      const current = sem.coerce(g.version);
      const min = sem.coerce(m.minGameVersion || ""),
        max = sem.coerce(m.maxGameVersion || "");
      if ((min && sem.lt(current, min)) || (max && sem.gt(current, max)))
        issue(
          "Version",
          "Moderate",
          "Outside declared game range " + m.supported,
          [i],
          "Verify the current build and mod release before starting a new game.",
          "mod.info",
          "Strong",
        );
    }
    let game = g.version?.match(/^\d+\.\d+/)?.[0];
    if (
      g.id === "294100" &&
      m.supported &&
      game &&
      !m.supported.split(", ").includes(game)
    ) {
      // A mod that lists only older versions is a likely failure; one that skips
      // the current version but lists newer ones is less certain.
      const num = (v) => v.split(".").map(Number),
        older = (v) => {
          let [a, b] = num(v),
            [c, d] = num(game);
          return a < c || (a === c && b < d);
        },
        listed = m.supported.split(", ").filter((v) => /^\d+\.\d+$/.test(v)),
        old = listed.length && listed.every(older);
      issue(
        "Version",
        old ? "Moderate" : "Low",
        old
          ? "Supports " + listed.join(", ") + " only; game is " + game
          : "Doesn't list " + game + " • supports " + m.supported,
        [i],
        old
          ? "This mod was not updated for " +
              game +
              ". Look for an updated version or a replacement, and test before a long game."
          : "Check release notes and version folders.",
      );
    }
    let sources = new Map(),
      community = sharedFor(m);
    for (let r of community.length ? [...rules, ...community] : rules) {
      const mine = personal.includes(r);
      if (
        String(r.game) !== g.id ||
        (mine
          ? !lookup(r.mod).includes(i)
          : !community.includes(r) && ![m.workshop, m.id].includes(r.mod)) ||
        !matches(m.version, r.range) ||
        !matches(g.version, r.gameRange)
      )
        continue;
      if (r.type === "message") {
        const text = r.text.trim(),
          k = i + "|" + text;
        if (m.enabled !== false && !notes.has(k)) {
          notes.add(k);
          const short = text.split(/(?<=[.!?])\s/)[0];
          issue(
            "Advice",
            r.severity || "Informational",
            (mine ? "Your note" : "Community note") +
              " • " +
              (short.length > 90 ? short.slice(0, 87) + "…" : short),
            [i],
            r.action || text,
            "",
            mine ? "Confirmed" : "Moderate",
            [{ source: r.source || "Personal rule", date: r.date }],
          );
        }
        continue;
      }
      if (
        !mine &&
        own.size &&
        lookup(r.other, true).some((x) => own.has(i + "|" + x))
      )
        continue;
      if (r.type === "patch") {
        m.patches.push(String(r.other));
        const candidates = lookup(r.other);
        const version =
          candidates.length === 1 ? mods[candidates[0]].version : null;
        (m.patchEvidence ??= []).push({
          id: String(r.other),
          source: r.source || "Personal rule",
          date: r.date,
          range: r.otherRange,
          version,
          valid:
            r.otherRange && version ? matches(version, r.otherRange) : null,
        });
        continue;
      }
      if (!m[r.type].some((x) => lower(x) === lower(r.other)))
        m[r.type].push(r.other);
      sources.set(r.type + "|" + lower(r.other), r);
    }
    const done = new Set();
    for (let type of [
      "requires",
      "after",
      "before",
      "incompatible",
      "optional",
    ])
      for (let name of m[type]) {
        if (!name) continue;
        const r = sources.get(type + "|" + lower(name)),
          source = r?.source || "",
          strict =
            !personal.includes(r) &&
            (["294100", "108600", "261550", "268500"].includes(g.id) ||
              !!source);
        let all = lookup(name, strict),
          similar = false;
        if (!all.length && !strict && type !== "incompatible") {
          all = lookup.loose(name);
          similar = all.length > 0;
        }
        const available = all.filter(
            (x) => !mods[x].missing && mods[x].status !== "Empty",
          ),
          on = available.filter((x) => mods[x].enabled);
        let x =
          on.length === 1
            ? on[0]
            : available.length === 1
              ? available[0]
              : null;
        if (x != null) {
          let pair = type + "|" + x;
          if (done.has(pair)) continue;
          done.add(pair);
          if (similar)
            issue(
              "Dependency",
              "Informational",
              "Requirement matched by similar name • " +
                name +
                " → " +
                mods[x].name,
              [i, x],
              "Check that this is the mod the author meant. Exact names or Workshop IDs avoid the guess.",
            );
        }
        const policy = personal.includes(r)
          ? "Personal rule"
          : r?.community
            ? "Community rule"
            : source
              ? "Workshop declaration"
              : type === "requires"
                ? "Required metadata"
                : "Metadata preference";
        const extra = r
          ? [{ source: source || policy, date: r.date, requirement: name }]
          : [];
        if (type === "optional") {
          if (!available.length)
            issue(
              "Dependency",
              "Informational",
              "Optional provider absent • " + name,
              [i],
              "Only needed for optional integrations.",
            );
          continue;
        }
        if (type === "requires") {
          if (x == null) {
            invalid.add(i);
            issue(
              "Dependency",
              available.length ? "Low" : "High",
              (available.length
                ? "Ambiguous provider: "
                : "Missing or external requirement: ") + name,
              [i, ...all],
              r?.action ||
                (available.length
                  ? "Choose one matching provider in the launcher."
                  : "Verify external content or DLC, then install the required provider if absent."),
              "",
              source ? "Strong" : "Confirmed",
              extra,
            );
            continue;
          }
          if (!m.needs.includes(x)) {
            m.needs.push(x);
            mods[x].dependants.push(i);
          }
          if (m.enabled && mods[x].enabled === false) invalid.add(i);
          if (m.enabled && mods[x].enabled === false)
            issue(
              "Dependency",
              "High",
              "Disabled requirement " + name,
              [i, x],
              "Enable the requirement in a copy of this playset.",
              "",
              source ? "Strong" : "Confirmed",
              extra,
            );
          if (m.enabled && mods[x].enabled == null)
            issue(
              "Dependency",
              "Informational",
              "Unverified activation • " + name,
              [i, x],
              "Confirm this provider in the launcher.",
              "",
              "Unknown",
            );
          let range = r?.otherRange,
            declared = m.requiresVersions?.[lower(name)],
            version = mods[x].version;
          if (range && !matches(version, range)) {
            let known = !!sem.coerce(String(version));
            if (known) invalid.add(i);
            issue(
              "Version",
              known ? "High" : "Informational",
              (known
                ? "Dependency version outside "
                : "Unknown provider version for ") + range,
              [i, x],
              r.action ||
                "Check the declared version constraint and update in a duplicate playset.",
              "",
              known ? "Confirmed" : "Unknown",
              extra,
            );
          } else if (declared && String(declared) !== String(version))
            issue(
              "Version",
              "Informational",
              "Dependency declares " + name + " " + declared,
              [i, x],
              "Check version policy with the author before changing versions.",
              "",
              "Moderate",
            );
          if ((g.id === "268500" || g.id === "108600") && i !== x) continue;
        }
        if (x == null) continue;
        if (type === "incompatible") {
          let pair = [i, x].sort((a, b) => a - b).join(",");
          if (
            !seen.has(pair) &&
            m.enabled !== false &&
            mods[x].enabled !== false
          )
            issue(
              "Incompatible",
              "High",
              "Declared incompatibility",
              [i, x],
              r?.action ||
                "Check for a documented compatibility patch before enabling both.",
              "",
              source ? "Strong" : "Confirmed",
              extra,
            );
          seen.add(pair);
          continue;
        }
        let [from, to] = type === "before" ? [i, x] : [x, i];
        edges.push({
          from,
          to,
          type,
          policy,
          mandatory:
            type === "requires" ||
            r?.mandatory === true ||
            !!m[type === "before" ? "forceBefore" : "forceAfter"]?.includes(
              name,
            ),
          source,
        });
      }
  }
  let proposal = arrange(mods, edges, pins, issue, invalid);
  // Propagate broken prerequisites once. Do not multiply a single root error into a wall of warnings.
  for (let x of invalid)
    for (let i of mods[x].dependants) {
      mods[i].blockedBy.push(x);
      invalid.add(i);
    }
  return { edges, ...proposal, invalid: [...invalid] };
}
module.exports = { graph, validate, cycleIn };
