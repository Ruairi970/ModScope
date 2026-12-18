const Roots = (() => {
  const symptoms = [
    [
      "My game will not launch",
      /dependency|requirement|framework|loader|version|metadata|order|dll|incompatible/i,
    ],
    [
      "My game crashes during startup",
      /dependency|requirement|framework|startup|syntax|version|metadata|order|incompatible/i,
    ],
    [
      "My game crashes when loading a save",
      /save|removed|missing|version|character|trait|culture|replacement|definition/i,
    ],
    [
      "My game crashes during gameplay",
      /script|event|exception|fatal|memory|violation/i,
    ],
    [
      "My game crashes at a particular date or event",
      /event|activity|date|script|trigger|effect|reference|scope/i,
    ],
    [
      "My game recently stopped working",
      /changed|updated|removed|added|build|version/i,
    ],
    [
      "My game has missing textures or graphical problems",
      /gfx|graphic|shader|asset|texture|portrait|model|dds|png|mesh|gui/i,
    ],
    [
      "A particular mod or feature is not working",
      /requirement|order|override|definition|ability|item|incompatible/i,
    ],
    [
      "My game is experiencing performance problems",
      /memory|loop|script|allocation|event|performance/i,
    ],
    ["My game crashes intermittently", /exception|fatal|memory|violation/i],
    ["I am experiencing another problem", /exception|fatal|error/i],
  ];
  const reason = (f) =>
    f.title
      .match(
        /^(?:Missing or external requirement: |Disabled requirement |Ambiguous provider: )(.+)/i,
      )?.[1]
      ?.toLowerCase();
  function analyze(
    s,
    {
      symptom = 10,
      diag,
      save,
      working,
      previous,
      history = [],
      description = "",
    } = {},
  ) {
    const { findings: fs, mods } = s,
      groups = [],
      edges = [],
      roots = new Map(),
      affected = new Map(),
      seen = new Set(),
      byMod = new Map();
    const link = (from, type, to, source, confidence = "Confirmed") =>
      edges.push({ from, type, to, source, confidence });
    const make = (id, title, ids, action, impact, strength = "Weak") => {
      const a = {
        id,
        title,
        ids: [...new Set(ids)],
        action,
        impact,
        strength,
        findings: [],
        related: [],
        support: [],
        against: [],
        logs: [],
        verify:
          "Repeat the same steps in a duplicate playset with a copied save. Change one condition and compare logs.",
      };
      groups.push(a);
      return a;
    };
    for (let [i, m] of mods.entries()) {
      for (let j of m.needs)
        link("mod:" + i, "requires", "mod:" + j, "Metadata");
      for (let id of m.patches || []) {
        const candidates = mods.flatMap((x, j) =>
          x.alias?.includes(String(id).toLowerCase()) ? [j] : [],
        );
        const j = candidates.length === 1 ? candidates[0] : null;
        const status =
          j == null
            ? "Missing or ambiguous"
            : mods[j].enabled
              ? "Active"
              : mods[j].enabled === false
                ? "Disabled"
                : "Unknown";
        const a = make(
          "patch:" + i + ":" + id,
          status + " patch candidate • " + id,
          [i, ...candidates],
          "Check parent requirements, supported releases and order with the author. Test the patch on a copy.",
          "A declared patch may address only some overlaps.",
          "Moderate",
        );
        const info = m.patchEvidence?.find((r) => r.id === id);
        a.support.push(
          "Declaration for " +
            m.name +
            " • " +
            (info?.source || "Personal rule") +
            ". No verified resolution inferred.",
        );
        if (info?.range)
          a.support.push(
            "Target patch range " +
              info.range +
              " • " +
              (info.valid === false
                ? "Version mismatch"
                : info.valid
                  ? "Declared range matched"
                  : "Version unknown"),
          );
        if (j != null) {
          const missing = fs.filter((f) => f.ids[0] === j && reason(f)),
            early = s.order.edges.some(
              (e) =>
                e.to === j &&
                mods[e.from].enabled &&
                mods[e.from].pos > mods[j].pos,
            );
          if (early)
            a.against.push(
              "Patch precedes a declared parent or ordering target.",
            );
          if (missing.length) a.against.push(...missing.map((f) => f.title));
          const overlaps = fs.filter(
            (f) =>
              ["Definitions", "Files"].includes(f.category) &&
              f.ids.includes(i) &&
              (!f.expected || f.title === "Different content at one path"),
          );
          const covered = overlaps.filter((f) => f.ids.includes(j));
          a.support.push(
            "Patch participates in " +
              covered.length +
              " of " +
              overlaps.length +
              " indexed parent overlaps. Participation does not establish a merge.",
          );
          const winner = covered.filter((f) =>
            f.details?.some(
              (d) => d.i === j && d.effect === "Last loose provider",
            ),
          );
          if (winner.length)
            a.support.push(
              "Patch wins " +
                winner.length +
                " loose paths. Inspect the resulting content.",
            );
          if (
            covered.some((f) =>
              f.ids.some(
                (k) =>
                  k !== j &&
                  mods[k].enabled &&
                  m.patches.some((p) =>
                    mods[k].alias?.includes(String(p).toLowerCase()),
                  ),
              ),
            )
          )
            a.against.push(
              "Multiple declared patches participate in one overlap.",
            );
        }
        link("mod:" + i, "patch candidate", a.id, "Personal rule", "Moderate");
      }
    }
    for (const e of s.order.edges)
      link(
        "mod:" + e.from,
        "before",
        "mod:" + e.to,
        e.source || e.policy,
        e.mandatory ? "Confirmed" : "Moderate",
      );
    for (let [k, f] of fs.entries()) {
      let name = reason(f);
      if (name && f.category === "Dependency" && mods[f.ids[0]]?.enabled) {
        const id = "requirement:" + name;
        const root =
          roots.get(id) ||
          make(id, f.title, [], f.action, f.consequence, f.strength);
        roots.set(id, root);
        root.findings.push(k);
        seen.add(k);
        link(id, "direct finding", f.id, f.rule, f.strength);
      }
    }
    for (let a of roots.values()) {
      let consumers = new Set(a.findings.map((k) => fs[k].ids[0]));
      for (let i of consumers)
        for (let j of mods[i].dependants || [])
          if (mods[j].enabled) consumers.add(j);
      a.ids = [
        ...new Set([...consumers, ...a.findings.flatMap((k) => fs[k].ids)]),
      ];
      for (let i of consumers) {
        if (!affected.has(i)) affected.set(i, new Set());
        affected.get(i).add(a);
      }
      a.support.push(
        consumers.size +
          " active consumers through declared dependencies. Related references are hypotheses only.",
      );
      a.verify =
        "Restore the matching requirement in a test copy, rescan and check which related errors remain.";
    }
    const other = new Map();
    for (let [k, f] of fs.entries()) {
      for (let i of f.ids)
        link(
          "mod:" + i,
          f.category === "References"
            ? "references"
            : f.category === "Replacement"
              ? "suppresses"
              : f.category === "Incompatible"
                ? "conflicts with"
                : "involved in",
          f.id,
          f.rule,
          f.strength,
        );
      if (f.file) link(f.id, "file", f.file, f.rule, f.strength);
      for (let x of f.details || [])
        if (x?.file && x.i != null) {
          link("mod:" + x.i, "provides", x.file, f.rule, f.strength);
          if (x.effect === "Last loose provider")
            link("mod:" + x.i, "overrides", f.file, f.rule, "Strong");
        }
      if (["Definitions", "References"].includes(f.category))
        link(
          f.id,
          f.category === "References" ? "references" : "definition",
          f.title.split(" • ").at(-1),
          f.rule,
          f.strength,
        );
      if (seen.has(k)) continue;
      const possible = new Set(
        f.ids.flatMap((i) => [...(affected.get(i) || [])]),
      );
      if (
        f.category === "References" &&
        possible.size &&
        f.severity !== "Critical" &&
        f.ids.every((i) => affected.has(i))
      ) {
        for (let a of possible) {
          a.related.push(k);
          link(
            a.id,
            "potentially explains",
            f.id,
            "Dependent reference",
            "Weak",
          );
        }
        continue;
      }
      const id =
        f.severity === "Critical"
          ? f.id
          : f.severity === "Informational"
            ? "info:" + f.category
            : f.category + ":" + f.ids.join(",") + ":" + f.rule;
      const a =
        other.get(id) ||
        make(
          id,
          f.severity === "Informational"
            ? "Observations • " + f.category
            : f.title,
          f.ids,
          f.action,
          f.consequence,
          f.strength,
        );

      other.set(id, a);
      a.findings.push(k);
    }
    for (const a of other.values())
      if (a.id.startsWith("info:")) {
        a.ids = [...new Set(a.findings.flatMap((i) => fs[i].ids))];
        a.action =
          "Expand individual records to review their separate evidence and recommendations.";
      }
    for (const [index, x] of history.entries()) {
      const trial = "trial:" + (index + 1);
      for (const id of x.ids)
        link(trial, "includes", "mod:" + id, x.verification || "Trial");
      link(trial, "observed", x.result, "User report", "User reported");
    }
    const changes = [],
      prior = new Map(working?.mods.map((m) => [m.path, m]) || []);
    if (working) {
      for (let [i, m] of mods.entries()) {
        let p = prior.get(m.path);
        prior.delete(m.path);
        if (
          !p ||
          p.digest !== m.digest ||
          p.version !== m.version ||
          p.updated !== m.updated ||
          p.enabled !== m.enabled ||
          p.pos !== m.pos
        ) {
          changes.push(i);
          link(
            "working snapshot",
            "changed",
            "mod:" + i,
            "Snapshot comparison",
          );
        }
      }
      for (let m of prior.values())
        link("current scan", "removes", m.name, "Snapshot comparison");
      let events = [...prior.values()].map((m) => "Removed " + m.name);
      for (let field of ["build", "version", "configs"])
        if (JSON.stringify(working[field]) !== JSON.stringify(s[field]))
          events.push("Changed " + field);
      if (changes.length || events.length)
        make(
          "changes",
          "Changed since working snapshot",
          changes,
          "Compare the working profile and run a regression trial.",
          "Timing alone does not identify a cause.",
          "Moderate",
        ).support.push(
          ...events,
          changes.length + " installed entries differ.",
        );
    }
    if (save) {
      let problems = save.mods
        .filter((x) => x.status !== "Listed")
        .map((x) => x.id + " • " + x.status);
      if (save.gameVersion && s.version && save.gameVersion !== s.version)
        problems.push("Save version differs • " + save.gameVersion);
      if (problems.length)
        make(
          "save",
          "Save metadata differences",
          [],
          "Check saved requirements and compare a fresh campaign with a separate save copy.",
          "Content may be unavailable. Never overwrite the original.",
          "Moderate",
        ).support.push(...problems);
    }
    for (let a of groups.filter((x) => !x.id.startsWith("info:")))
      for (let i of a.ids) {
        if (!byMod.has(i)) byMod.set(i, []);
        byMod.get(i).push(a);
      }
    const logOnly = new Map();
    for (let [k, x] of (diag?.groups || []).entries()) {
      const matches = x.matches.filter((y) => mods[y.i]?.enabled);
      let attached = new Set();
      for (let y of matches) {
        link("log:" + k, y.role, "mod:" + y.i, y.term, y.strength);
        for (let a of byMod.get(y.i) || [])
          if (
            y.term?.length >= 4 &&
            [...a.findings, ...a.related].some((j) =>
              (fs[j].title + " " + fs[j].file)
                .toLowerCase()
                .includes(y.term.toLowerCase()),
            )
          )
            attached.add(a);
      }
      if (!attached.size) {
        const id = "log:" + x.category + ":" + matches.map((y) => y.i);
        const a =
          logOnly.get(id) ||
          make(
            id,
            "Log • " + x.category,
            matches.map((y) => y.i),
            x.action,
            "A reporting mod may be a victim. Message count does not prove impact.",
          );
        logOnly.set(id, a);
        attached.add(a);
      }
      for (let a of attached) {
        a.logs.push(k);
        link(a.id, "shares evidence", "log:" + k, "Log index", "Weak");
      }
    }
    const now = new Set(fs.map((f) => f.key)),
      old = new Set(previous?.findings.map((f) => f.key) || []),
      delta = { new: [], gone: [], remaining: [], recheck: [] };
    if (previous) {
      for (let f of fs)
        (old.has(f.key) ? delta.remaining : delta.new).push(f.title);
      for (let f of previous.findings)
        if (!now.has(f.key)) delta.gone.push(f.title);
      for (let a of previous.groups || [])
        if (a.id.startsWith("requirement:") && !roots.has(a.id)) {
          const resolvedName = a.id.slice(12);
          const provider = mods.find(
            (m) => m.enabled && m.alias?.includes(resolvedName),
          );
          if (provider)
            link(
              "current scan",
              "restores",
              resolvedName,
              "Active requirement alias",
              "Moderate",
            );
          const left = a.related
            .map((k) => previous.findings[k])
            .filter((f) => now.has(f.key));
          delta.recheck.push(
            a.title +
              " no longer reported • " +
              (a.related.length - left.length) +
              " related observations disappeared, " +
              left.length +
              " remain.",
          );
          for (let f of left)
            for (let b of groups)
              if (
                [...b.related, ...b.findings].some((k) => fs[k].key === f.key)
              )
                b.against.push(
                  "Still present without " +
                    a.title +
                    ". Earlier explanation weakened.",
                );
        }
    }
    const tokens = description.toLowerCase().match(/[\w.]{5,}/g) || [];
    for (let a of groups) {
      const rows = a.findings.map((i) => fs[i]),
        first = rows[0],
        text = [
          a.title,
          ...a.ids.map((i) => mods[i].name),
          ...rows.map((f) => f.title + " " + f.file),
          ...a.logs.map((i) => diag.groups[i].key),
        ].join(" ");
      a.info = first?.severity === "Informational";
      if (symptom === 8 && a.logs.some((k) => diag.groups[k].count > 1))
        a.support.push(
          "Repeated processing is possible. Measure frame times in the same scene. Frequency alone does not establish impact.",
        );
      a.relevant =
        symptoms[symptom][1].test(text) ||
        tokens.some((t) => text.toLowerCase().includes(t));
      const changed = a.ids.some((i) => changes.includes(i)),
        direct =
          !!first &&
          ["Dependency", "Order", "Incompatible"].includes(first.category) &&
          first.strength === "Confirmed" &&
          (!["Order"].includes(first.category) ||
            first.details.some((x) => x.mandatory) ||
            s.order.edges.some(
              (e) =>
                e.mandatory &&
                first.ids[0] === e.from &&
                first.ids[1] === e.to &&
                mods[e.from].pos > mods[e.to].pos,
            )) &&
          a.ids.some((i) => mods[i]?.enabled);
      const inactive = a.ids.length && !a.ids.some((i) => mods[i].enabled);
      if (inactive) a.against.push("No confirmed active provider.");
      if (first) a.support.push(first.evidence || first.title);
      if (a.logs.length)
        a.support.push("Log association • " + diag.groups[a.logs[0]].key);
      if (changed)
        a.support.push("Participant changed since the working profile.");
      const active = a.ids.filter((i) => mods[i].enabled);
      if (
        active.length &&
        history.some(
          (x) => x.result === "Pass" && active.every((i) => x.ids.includes(i)),
        )
      )
        a.against.push(
          "Passed with the implicated group present. It may be insufficient on its own.",
        );
      if (
        active.length &&
        history.some(
          (x) => x.result === "Fail" && active.every((i) => !x.ids.includes(i)),
        )
      )
        a.against.push(
          "Failed without this group. Look for another explanation.",
        );
      a.classification = a.info
        ? "Observation"
        : direct
          ? "Confirmed configuration problem"
          : a.against.length
            ? "Weak association"
            : a.logs.length &&
                first &&
                ["Confirmed", "Strong", "Moderate"].includes(first.strength) &&
                a.relevant
              ? "Strongly supported explanation"
              : a.strength === "Weak"
                ? "Weak association"
                : "Plausible explanation";
      a.why =
        [
          direct ? "Direct requirement or ordering evidence" : "",
          a.relevant ? "Matches reported symptom" : "",
          changed ? "Recent change" : "",
          a.logs.length ? "Log link" : "",
          a.against.length ? "Counterevidence" : "",
        ]
          .filter(Boolean)
          .join(" · ") || "Review in context";
      if (
        a.info &&
        a.relevant &&
        symptom === 6 &&
        rows.some((f) => f.title === "Different content at one path")
      ) {
        a.why =
          "Symptom matches an asset path. Inspect winning providers before changing this playset.";
      }
      a.rank = [
        first?.severity === "Critical",
        !a.info,
        !inactive,
        direct,
        !a.against.length,
        a.relevant,
        !!first && !!a.logs.length,
        changed,
        a.strength !== "Weak",
        Math.min(20, a.ids.length),
      ];
    }
    groups.sort((a, b) => {
      for (let i in a.rank) {
        const n = Number(b.rank[i]) - Number(a.rank[i]);
        if (n) return n;
      }
      return 0;
    });
    return { groups, edges, changes, delta };
  }
  return { symptoms, analyze };
})();
if (typeof module !== "undefined") module.exports = Roots;
