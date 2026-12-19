// Investigation records live with each game's scan in the same IndexedDB transaction.
const Guide = (() => {
  const strategies = [
    "Auto",
    "Targeted",
    "Delta",
    "Binary",
    "Pairs",
    "Regression",
    "Multiple",
    "Repeat",
    "Confirmation",
  ];
  const outcomes = [
    "Pass",
    "Fail",
    "Inconclusive",
    "Timed out",
    "Invalid configuration",
    "Cancelled",
  ];
  const currentCase = () => d?.cases?.find((x) => x.id === d.caseId);
  const det = (label, content) =>
    "<details><summary>" + esc(label) + "</summary>" + content + "</details>";
  const button = (label, key, i = "", style = "") =>
    btn(label, "guide-" + key, i, style);
  const history = () =>
    panel(
      "Investigation history",
      (d.cases || [])
        .map((x, i) =>
          row(
            '<b class="grow">' + esc(x.problem) + "</b>",
            esc(date(x.time)),
            esc(x.status),
            button("Review", "past", i),
            x.closed ? "" : button("Resume", "open", i),
          ),
        )
        .join("") || "No recorded investigations.",
    );
  const timeline = (c, title, detail) =>
    c.actions.push({ time: Date.now(), title, detail });
  function capture(c) {
    const r = analysis(c);
    // A few fields per finding (roots.js reads key and title by index), and only
    // the first scan plus the last five.
    c.scans.push({
      snapshot: snapshot(s),
      findings: slimFindings(s.findings),
      groups: r.groups,
      delta: r.delta,
      errors: s.errors,
    });
    slimCase(c);
    c.scanTime = s.time;
    timeline(c, "Scan", r.delta);
  }
  function analysis(c) {
    const previous = c.scans.at(c.scanTime === s.time ? -2 : -1);
    const result = Roots.analyze(s, {
      symptom: c.symptom,
      description: c.problem + " " + c.steps,
      working: known(),
      previous,
      diag: !c.stale && c.logTime === s.time ? c.log : null,
      save: !c.stale && c.saveTime === s.time ? c.save : null,
      history: c.test && !c.test.invalid ? c.test.history : [],
    });
    if (c.test && !c.test.invalid) {
      const p = Trials.plan(c.test);
      for (let ids of p.confirmed) {
        const a = {
          id: "experiment:" + ids.join(","),
          title: "Repeated failure • " + names(ids).join(" + "),
          ids,
          classification: "Experimentally reproduced failure",
          why: "Repeated failure with passing removal controls",
          support: [
            "Observed together in the failing set. Removal controls passed. See trial counts below.",
          ],
          against: [],
          action:
            "Test a proposed resolution in a copy and repeat the control.",
          verify: "Retest the same steps with the original files restored.",
          impact: "Only this objective and configuration were observed.",
          findings: [],
          related: [],
          logs: [],
          rank: [false],
        };
        result.groups.unshift(a);
        for (let id of ids)
          result.edges.push({
            from: a.id,
            to: "mod:" + id,
            type: "confirmed by testing",
            confidence: "Observed combination only",
            source: "Reported trials",
          });
      }
    }
    return result;
  }
  function onScan() {
    const c = currentCase();
    if (!c || c.closed) return;
    const t = c.test;
    delete c.stale;
    delete c.focus;
    if (t) {
      const prior = c.scans.at(-1).snapshot;
      if (
        JSON.stringify([
          prior.build,
          prior.version,
          prior.configs,
          prior.mods.map((m) => [
            m.path,
            m.pos,
            m.enabled,
            m.digest,
            m.updated,
            m.version,
            m.requires,
          ]),
        ]) !==
        JSON.stringify([
          s.build,
          s.version,
          s.configs,
          s.mods.map((m) => [
            m.path,
            m.pos,
            m.enabled,
            m.digest,
            m.updated,
            m.version,
            m.requires,
          ]),
        ])
      ) {
        t.invalid = true;
        c.status = "Invalidated by configuration changes";
      }
      Trials.reset(t);
    }
    capture(c);
  }
  function onLog(a) {
    const c = currentCase();
    if (!c || c.closed) return;
    c.log = a;
    c.logError = "";
    c.logTime = s.time;
    if (
      a.items[0]?.time &&
      s.mods.some((m) => m.enabled && m.updated * 1000 > a.items[0].time)
    ) {
      c.logTime = null;
      c.logError = " • predates an active Workshop update";
    }
    timeline(c, "Log evidence", {
      scan: s.time,
      items: a.items,
      groups: a.groups,
    });
  }
  function setup() {
    return (
      panel(
        "Investigate a problem",
        "<p>Choose the closest symptom. ModScope will rescan this installation and inspect recent local logs. Your launcher and saves stay untouched.</p>" +
          row(
            select(
              "problem",
              Roots.symptoms.map((x) => x[0]),
              4,
            ),
            input("description", "Optional details", d.symptom || ""),
          ) +
          '<textarea id="steps" placeholder="Steps to reproduce, date or event (optional)" aria-label="Steps to reproduce"></textarea>' +
          row(
            button("Collect evidence", "create", "", "primary"),
            button("Cancel", "back"),
          ),
      ) + history()
    );
  }
  function conclusions(c) {
    const t = c.test,
      p = t && Trials.plan(t),
      r = analysis(c),
      lead = r.groups.find(
        (a) => !a.info && a.ids.every((i) => s.mods[i].enabled !== false),
      ),
      confirmed = p?.confirmed?.length;
    return {
      problem: c.problem,
      steps: c.steps,
      status: c.status,
      outcome: p?.outcome || lead?.classification || "Insufficient evidence",
      explanation: p?.reason || lead?.title || "Cause unknown",
      remaining: p?.candidates.map((i) => t.names[i]),
      suspects: confirmed
        ? p.confirmed.map((group) => group.map((i) => t.names[i]))
        : names(lead?.ids || []),
      support: lead?.support,
      contradictions: lead?.against,
      observations: p?.counts.map((x) => ({
        enabled: x.ids.map((i) => t.names[i]),
        pass: x.Pass,
        fail: x.Fail,
      })),
      recommended: confirmed
        ? "Check the isolated combination for documented updates or patches. Compare the passing control with the proposed fix in a copy."
        : lead?.action || "Collect a failed session and repeat with a control.",
      verification:
        "Repeat the original steps on a separate copy with the change, then reverse it and retest.",
      uncertainty:
        "Observed outcomes apply only to these conditions. Logs may identify a victim. No general fix or save safety is established.",
      restore:
        "Switch back to the untouched original launcher playset and original files. Keep test saves separate and check cloud sync before loading.",
    };
  }
  // At most `limit` rows per list (100, more on request): 13,000 rows at once
  // took half a second and 52,000 DOM nodes.
  let limit = 100;
  function list(a, ids) {
    const more = ids.length - limit;
    return (
      ids
        .slice(0, limit)
        .map(
          (i) =>
            '<div class="item">' +
            row(
              '<b class="grow">' + esc(a[i].title) + "</b>",
              esc(a[i].severity),
              btn("Evidence", "finding", i),
            ) +
            "</div>",
        )
        .join("") +
      (more > 0
        ? row(
            esc(more.toLocaleString()) + " more",
            button("Show 100 more", "more"),
          )
        : "")
    );
  }
  function grouped(r, c) {
    let view = c?.view || 0;
    const toolbar = row(
      select(
        "groupView",
        [
          "Grouped problems",
          "Individual findings",
          "By mod",
          "By category",
          "By severity",
        ],
        view,
      ),
      button("Show", "view"),
      s.omitted
        ? s.findings.length.toLocaleString() +
            " shown of " +
            (s.findings.length + s.omitted).toLocaleString() +
            " underlying findings"
        : s.findings.length.toLocaleString() + " underlying findings",
    );
    if (view === 1)
      return (
        toolbar +
        list(
          s.findings,
          s.findings.map((_, i) => i),
        )
      );
    if (view > 1) {
      let buckets = new Map();
      s.findings.forEach((f, k) => {
        for (const label of view === 2
          ? f.ids.length
            ? f.ids.map((i) => s.mods[i].name + " #" + (i + 1))
            : ["Unassigned"]
          : [view === 3 ? f.category : f.severity]) {
          if (!buckets.has(label)) buckets.set(label, []);
          buckets.get(label).push(k);
        }
      });
      return (
        toolbar +
        [...buckets]
          .map(([label, ids]) =>
            det(label + " · " + ids.length, list(s.findings, ids)),
          )
          .join("")
      );
    }
    return (
      toolbar +
      (r.groups
        .map(
          (a, i) =>
            '<details class="item" ' +
            (i === 0 || a.rank[0] ? "open" : "") +
            "><summary>" +
            esc(
              (a.rank[0] ? "Critical · " : "") +
                a.title +
                "  ·  " +
                a.classification,
            ) +
            " </summary><p>" +
            esc(a.why) +
            "</p>" +
            row(
              a.ids.length + " participants",
              a.findings.length + " direct",
              a.related.length + " potentially related",
              a.logs.length + " log groups",
            ) +
            "<p>" +
            join(names(a.ids).slice(0, 10)) +
            (a.ids.length > 10 ? " …" : "") +
            "</p>" +
            "<p>" +
            esc(a.support.join(" ")) +
            '</p><p class="Moderate">' +
            esc(
              a.against.join(" ") ||
                "No counterexample recorded. Causation remains uncertain.",
            ) +
            "</p>" +
            "<div>" +
            esc(a.impact) +
            "</div><b>" +
            esc(a.action) +
            "</b><p>" +
            esc(a.verify) +
            "</p>" +
            (a.findings.length || a.related.length
              ? det(
                  "Underlying evidence",
                  list(s.findings, [...a.findings, ...a.related]),
                )
              : "") +
            (a.logs.length
              ? det(
                  "Matching log messages",
                  pre(a.logs.map((k) => c.log.groups[k])),
                )
              : "") +
            (a.ids.some((j) => s.mods[j].enabled) && !a.info
              ? button("Focus trial on this group", "focus", i)
              : "") +
            "</details>",
        )
        .join("") ||
        "<p>Insufficient evidence. Import a log or run a controlled trial.</p>") +
      button("Relationship evidence", "edges")
    );
  }
  function advice(c, r, p) {
    const a = r.groups.find((x) => !x.info);
    if (c.stale && !c.test)
      return [
        "Refresh evidence",
        "refresh",
        "Recheck saved evidence after reopening.",
      ];
    if (c.test && !c.test.invalid)
      return p.ids
        ? ["Continue trial " + (c.test.history.length + 1), "lab", p.reason]
        : ["Review conclusion", "summary", p.reason];
    if (
      s.mods.some((m) => m.enabled == null && !m.missing) ||
      s.errors.some((x) => /active list|activation/i.test(x))
    )
      return [
        "Verify active set",
        "order",
        "Unknown activation can invalidate an isolation test.",
      ];
    if (
      a?.classification === "Confirmed configuration problem" ||
      s.order.invalid.some((i) => s.mods[i].enabled)
    )
      return [
        "Review configuration",
        "issues",
        a?.action || "Check required content.",
      ];
    if (
      c.symptom === 2 &&
      c.saveTime !== s.time &&
      ["1158310", "294100"].includes(g.id)
    )
      return [
        "Inspect save copy",
        "save",
        "Compare saved identifiers with the current playset first.",
      ];
    if (
      c.symptom === 6 &&
      r.groups.some((x) => x.info && x.relevant && x.title.includes("Files"))
    )
      return [
        "Inspect visual providers",
        "issues",
        "Check asset paths and shader messages before isolating an overhaul.",
      ];
    if (c.symptom === 8 && !c.log)
      return [
        "Collect a session log",
        "log",
        "Measure frame time in a repeatable scene. Repeated errors are leads only.",
      ];
    if (!a && c.logTime !== s.time)
      return ["Import log", "log", "An error log can narrow the first test."];
    return [
      "Prepare targeted test",
      "lab",
      a?.action || "Test the original set and a safe baseline.",
    ];
  }
  function view() {
    const c = currentCase();
    if (!c || d.newCase) return setup();
    const r = analysis(c),
      t = c.test,
      p = t && Trials.plan(t);
    const [next, key, reason] = advice(c, r, p);
    const freshness = (v, time) =>
      !v
        ? "Unavailable"
        : c.stale || time !== s.time
          ? "Outdated • refresh"
          : "Indexed for this scan";
    const changesSince = changes(known() || d.history[1], s);
    const coverage = [
      [
        "Game",
        g.name +
          " · " +
          (s.version || "version unavailable") +
          " · build " +
          (s.build || "?"),
      ],
      [
        "Active order",
        s.capabilities.Activation +
          " · " +
          Trials.active(s).length +
          " active · " +
          s.mods.filter((m) => m.enabled == null && !m.missing).length +
          " unknown",
      ],
      [
        "Inventory",
        s.mods.length +
          " entries · " +
          s.mods.filter((m) => !m.version).length +
          " versions unavailable · " +
          s.errors.length +
          " scan warnings",
      ],
      [
        "Logs",
        freshness(c.log, c.logTime) +
          (c.log
            ? " · " +
              c.log.groups.length +
              " groups · " +
              date(c.log.items[0]?.time) +
              (c.log.truncated ? " · incomplete" : "")
            : "") +
          (c.logError || ""),
      ],
      ["Save", freshness(c.save, c.saveTime)],
      ["Working snapshot", known()?.name || "Unavailable"],
      ["Earlier investigations", d.cases.length - 1],
    ];
    return (
      row(
        '<h2 class="grow">' + esc(c.problem) + "</h2>",
        button("New investigation", "new"),
        button("Conclusion", "summary"),
        button("Export history", "export"),
      ) +
      "<p>" +
      [c.steps, c.status]
        .filter(Boolean)
        .map(esc)
        .concat(date(c.time))
        .join(" · ") +
      "</p>" +
      panel(
        "Next action",
        row(
          button(next, key, "", "primary"),
          '<span class="grow">' + esc(reason) + "</span>",
        ) +
          row(
            button("Refresh evidence", "refresh"),
            button("Open log", "log"),
            button("Crash folder", "folder"),
            ["1158310", "294100"].includes(g.id)
              ? button("Save copy", "save")
              : "",
            button("Load order", "order"),
            button("Stability Lab", "lab"),
            button("Reports", "reports"),
          ),
      ) +
      panel(
        "Evidence · " + date(s.time),
        table(
          ["Source", "Availability"],
          coverage.map((x) => tr(x.map(esc))).join(""),
        ) +
          det(
            "Versions and current order",
            pre(s.mods.map((m) => [m.pos, m.name, m.version, m.updated])),
          ) +
          det("Snapshot changes · " + changesSince.length, pre(changesSince)) +
          (c.scans.length > 1
            ? det(
                "Rescan • " +
                  r.delta.gone.length +
                  " no longer reported · " +
                  r.delta.remaining.length +
                  " remain · " +
                  r.delta.new.length +
                  " new",
                pre(r.delta) +
                  "<p>Changes in coverage and activation can also remove findings.</p>",
              )
            : "") +
          (c.save ? det("Save evidence", pre(c.save)) : "") +
          (c.log
            ? det(
                "Log sources • confirm these match the failed session",
                pre(c.log.items.map((x) => [x.file, date(x.time)])),
              )
            : "") +
          (s.errors.length ? det("Scan warnings", pre(s.errors)) : "") +
          row(
            button("Mark scanned configuration working", "working"),
            button("Compare snapshots", "snapshots"),
            button("Paths and version", "settings"),
          ),
      ) +
      panel(
        "Ranked explanations",
        '<p>Direct active constraints come first, followed by symptom matches, corroborating evidence and changes. A confirmed check does not prove the cause of a crash.</p><div id="groups">' +
          grouped(r, c) +
          "</div>",
      ) +
      panel(
        "Investigation timeline",
        det(
          "Review " + c.actions.length + " actions",
          c.actions
            .slice()
            .reverse()
            .map((a) => det(date(a.time) + " · " + a.title, pre(a.detail)))
            .join(""),
        ) +
          row(
            button("Initial evidence", "initial"),
            button("Close investigation", "finish"),
          ),
      ) +
      history()
    );
  }
  const checkedIds = (cls) =>
    [...document.querySelectorAll("." + cls + ":checked")].map((x) =>
      Number(x.value),
    );
  const line = (i, m, cls, on) =>
    '<label><input class="' +
    cls +
    '" value="' +
    i +
    '" type="checkbox" ' +
    (on ? "checked" : "") +
    "> " +
    esc(m.name) +
    // A bare Workshop number says nothing next to the name.
    (m.id && !/^\d+$/.test(m.id) && m.id !== m.name
      ? " <small>" + esc(m.id) + "</small>"
      : "") +
    "</label>";
  function config(c) {
    const r = analysis(c),
      hints =
        c.focus ||
        r.groups.find(
          (a) =>
            !a.info &&
            !a.against.length &&
            a.ids.some((i) => s.mods[i].enabled),
        )?.ids ||
        r.changes;
    const active = Trials.active(s);
    return panel(
      "Prepare a diagnostic playset",
      "<p>Confirm essential content before beginning. Recognized requirements are kept automatically.</p>" +
        safety() +
        row(
          select(
            "strategy",
            strategies,
            c.symptom === 9 ? 7 : c.symptom === 5 && known() ? 5 : 0,
          ),
          button("Prepare first trial", "begin", "", "primary"),
          button("Back to evidence", "return"),
        ) +
        '<h3>Keep enabled throughout</h3><div class="trial-list">' +
        active
          .map((i) =>
            line(
              i,
              s.mods[i],
              "must",
              s.mods[i].builtin ||
                s.mods[i].workshop === "2962333032" ||
                s.mods[i].dependants?.some((j) => s.mods[j].enabled),
            ),
          )
          .join("") +
        "</div>" +
        det(
          "Target group · " + join(names(hints).slice(0, 4)),
          '<div class="trial-list">' +
            active
              .map((i) => line(i, s.mods[i], "target", hints.includes(i)))
              .join("") +
            "</div>",
        ) +
        "<p>Auto tests the original and baseline, then contrasts the focus group. Multiple checks for separate failures. Repeat records five trials. Confirmation reduces and rechecks the smallest observed failing group.</p>",
    );
  }
  function ordered(t, ids) {
    return (
      ids
        .map(
          (i, k) => k + 1 + ". " + t.names[i] + " [" + t.identifiers[i] + "]",
        )
        .join("\n") || "No mods"
    );
  }
  function checklist(t, p) {
    const x = Trials.diff(t, t.last, p.ids);
    const tasks = [...x.off, ...x.on, ...x.move];
    const todos = tasks
      .map((i) => {
        const label = x.off.includes(i)
          ? "Disable"
          : x.on.includes(i)
            ? "Enable"
            : "Move";
        const deps = x.reasons[i] || [];
        return (
          '<label><input type="checkbox" class="task" value="' +
          i +
          '" ' +
          (t.checked.includes(i) ? "checked" : "") +
          "> <b>" +
          label +
          "</b> " +
          esc(t.names[i]) +
          " · " +
          esc(t.identifiers[i]) +
          (label === "Disable" ? "" : " · position " + (p.ids.indexOf(i) + 1)) +
          (deps.length
            ? " · required by " + join(deps.map((j) => t.names[j]))
            : "") +
          "</label>"
        );
      })
      .join("");
    return panel(
      "Trial " +
        (t.history.length + 1) +
        "  ·  " +
        p.candidates.length +
        " candidates",
      "<p>" +
        esc(p.reason) +
        "</p><small>" +
        esc(
          t.strategy === "Repeat"
            ? "Up to five observations per repeated set"
            : p.candidates.length > 1
              ? ((n) =>
                  "About " +
                  n +
                  (n === 1 ? " trial" : " trials") +
                  " to narrow down a single culprit. Controls and interactions require additional trials.")(
                  Math.ceil(Math.log2(p.candidates.length)),
                )
              : "Compare this set with its control.",
        ) +
        "</small>" +
        row(
          "<b>Disable " + x.off.length + "</b>",
          "Enable " + x.on.length,
          "Move " + x.move.length,
          "Keep " + (x.keep.length + x.disabled.length) + " unchanged",
          t.history.length
            ? "From last confirmed set"
            : "From scanned order • check against launcher",
        ) +
        (tasks.length
          ? row(
              input("taskSearch", "Search changes"),
              button("Check all changes", "bulk"),
            ) +
            '<div class="trial-list">' +
            todos +
            "</div>"
          : "<p>No switches suggested. Check the full list and order before recording a result.</p>") +
        det(
          "Full target · " +
            p.ids.length +
            " enabled · " +
            x.disabled.length +
            " stay off",
          pre(ordered(t, p.ids)) +
            pre(
              "Essential closure • " + t.base.map((i) => t.names[i]).join(", "),
            ),
        ) +
        row(
          button("Copy changes", "copy"),
          button("Export trial", "trial"),
          button("Export enabled list", "list"),
          button("Restore checklist", "restore"),
        ) +
        "<p>Use a separate playset and a save copy. Verification compares the configured local list, not runtime loading.</p>" +
        row(
          ModLists.can()
            ? button("Apply this list for me", "apply", "", "primary")
            : "",
          button(
            "Verify configuration",
            "verify",
            "",
            ModLists.can() ? "" : "primary",
          ),
          button("Confirm manually", "manual"),
          "<b>" + esc(t.verification) + "</b>",
        ) +
        (t.check
          ? ((items) =>
              items.length
                ? '<ul class="checks">' +
                  items.map((x) => "<li>" + esc(x) + "</li>").join("") +
                  "</ul>"
                : "")([
              ...t.check.changes,
              ...t.check.wrong,
              ...(t.check.configs
                ? [
                    "Activation file or settings fingerprint changed. Check unrelated settings.",
                  ]
                : []),
            ])
          : "") +
        (t.paused
          ? button("Resume trial", "pause")
          : row(
              button("Pause", "pause"),
              input("observation", "Trial observation"),
              ...outcomes.map((x, i) => button(x, "answer", i)),
            )) +
        "<small>Pass means the reported symptom did not occur. Fail means the same symptom occurred. Other outcomes pause the search.</small>",
    );
  }
  function labView(c) {
    const t = c.test;
    if (!t) return config(c);
    const p = Trials.plan(t),
      h = t.history,
      options = h.map((x, i) => "#" + (i + 1) + " " + x.result);
    return (
      row(
        '<h2 class="grow">' + esc(c.problem) + "</h2>",
        button("Evidence", "return"),
        button("Conclusion", "summary"),
        button("Export history", "export"),
      ) +
      "<p>" +
      esc(c.steps) +
      " · " +
      esc(t.strategy) +
      " · " +
      t.all.length +
      " original · " +
      t.base.length +
      " essential · " +
      h.length +
      " recorded</p>" +
      (p.ids
        ? checklist(t, p)
        : panel(
            p.outcome,
            "<p>" +
              esc(p.reason) +
              "</p>" +
              pre(p.confirmed.map((group) => group.map((i) => t.names[i]))) +
              row(
                button("Review conclusion", "summary"),
                button("Restore checklist", "restore"),
                button("New series", "restart"),
              ),
          )) +
      panel(
        "Testing strategy",
        row(
          select("strategy", strategies, strategies.indexOf(t.strategy)),
          button("Switch strategy", "switch"),
          button("Recheck last trial", "retry"),
          button("Archive series", "restart"),
        ) +
          "<p>Binary can miss interactions. Pairs samples up to 12 prioritized participants. Confirmation repeats suspects after removal controls. Multiple searches the remaining collection for independent failures.</p>",
      ) +
      panel(
        "Trial history",
        (h.length
          ? row(
              button("Undo last answer", "undo"),
              select("trialA", options, 0),
              select("trialB", options, h.length - 1),
              button("Compare trials", "compare"),
            )
          : "") +
          h
            .map((x, i) =>
              det(
                "#" +
                  (i + 1) +
                  " · " +
                  x.result +
                  " · " +
                  x.verification +
                  " · " +
                  date(x.time),
                "<p>" +
                  esc(x.reason) +
                  " · " +
                  esc(x.note) +
                  "</p>" +
                  pre(ordered(t, x.ids)) +
                  row(
                    select("correct" + i, outcomes, outcomes.indexOf(x.result)),
                    button("Correct answer", "correct", i),
                    button("Restart here", "rewind", i),
                  ),
              ),
            )
            .join("") +
          det(
            "Observation counts",
            pre(
              p.counts.map((x) => [
                x.ids.map((i) => t.names[i]),
                x.Pass + " pass",
                x.Fail + " fail",
              ]),
            ),
          ) +
          det("Corrections", pre(t.audit)),
      )
    );
  }
  function lab() {
    const c = currentCase();
    return c && !c.closed
      ? labView(c)
      : panel(
          "Differential testing",
          "<p>Collect evidence and prepare a dependency-aware checklist for each trial.</p>" +
            button("Investigate a problem", "new", "", "primary"),
        );
  }
  function scrollGroups() {
    document.getElementById("groups")?.scrollIntoView();
  }
  async function collect(c) {
    c.logError = "";
    const items = await job("logs", { path: s.logs });
    const latest = items
      .filter((x) => /\.(log|rpt|crash|err)$|exception\.txt/i.test(x.file))
      .slice(0, 3);
    if (!latest.length && d.sessions[0]?.items?.length) {
      // Re-index a previously imported source for this game. Never reuse stale ownership.
      latest.push(...d.sessions[0].items.filter((x) => x.file).slice(0, 3));
    }
    if (latest.length)
      try {
        await diagnose(latest.map((x) => x.file));
      } catch (e) {
        c.logError = " • " + e.message;
      }
    else c.logError = " • no recent diagnostic files detected";
  }
  function summary() {
    const c = currentCase();
    if (!c) return;
    const x = conclusions(c);
    delete x.support;
    delete x.steps;
    x.problem = Roots.symptoms[c.symptom][0];
    return x;
  }
  async function act(a, i) {
    let c = currentCase(),
      t = c?.test,
      p = t && Trials.plan(t);
    const save = async (dest = page) => {
      await persist();
      go(dest);
    };
    const archive = () => {
      if (t) {
        (c.series ??= []).push(t);
        delete c.test;
      }
    };
    switch (a) {
      case "new":
        d.newCase = true;
        return go(12);
      case "back":
        delete d.newCase;
        return go(c ? 12 : 0);
      case "create": {
        const symptom = +val("problem"),
          description = val("description"),
          steps = val("steps");
        const existing = d.caseId;
        delete d.caseId;
        try {
          await scan();
        } catch (e) {
          d.caseId = existing;
          throw e;
        }
        c = {
          id: crypto.randomUUID(),
          game: g.id,
          version: s.version,
          problem:
            Roots.symptoms[symptom][0] +
            (description ? " • " + description : ""),
          steps,
          symptom,
          time: Date.now(),
          actions: [],
          status: "Collecting evidence",
          scans: [],
        };
        d.caseId = c.id;
        delete d.newCase;
        d.cases = pruneCases([c, ...(d.cases || [])]);
        capture(c);
        await persist();
        await collect(c);
        c.status = "Reviewing evidence";
        return save(12);
      }
      case "open":
        d.caseId = d.cases[i].id;
        delete d.newCase;
        c = currentCase();
        if (c.scanTime !== s.time) onScan();
        else if (c.test) c.test.verification = "Unverified";
        return save(12);
      case "past":
        return modal(
          "Recorded investigation",
          pre(d.cases[i].final || d.cases[i].problem) +
            det("Full private record", pre(d.cases[i])),
        );
      case "refresh":
        await scan();
        await collect(c);
        return save();
      case "log":
        return action("log");
      case "folder":
        return action("logdir");
      case "save":
        return action("save");
      case "lab":
        return go(5);
      case "return":
        delete d.newCase;
        return go(12);
      case "order":
        return go(4);
      case "reports":
        return go(10);
      case "settings":
        return go(11);
      case "snapshots":
        return go(9);
      case "issues":
        return scrollGroups();
      case "more":
        limit += 100;
        return render();
      case "view":
        limit = 100;
        c.view = +val("groupView");
        render();
        scrollGroups();
        return persist();
      case "edges":
        return modal(
          "Relationship evidence",
          pre({
            nodes: s.mods.map((m, i) => ["mod:" + i, m.name]),
            edges: analysis(c).edges,
          }),
        );
      case "initial": {
        // A summary: the whole record can hold thousands of findings.
        const x = c.scans[0],
          by = {};
        for (const f of x.findings) by[f.severity] = (by[f.severity] || 0) + 1;
        return modal(
          "Initial configuration and evidence",
          "<p>" +
            esc(date(x.snapshot?.time)) +
            " · " +
            esc((x.snapshot?.mods?.length ?? 0).toLocaleString()) +
            " mods · " +
            esc(x.findings.length.toLocaleString()) +
            " findings" +
            (Object.keys(by).length
              ? " (" +
                Object.entries(by)
                  .map(([k, n]) => n.toLocaleString() + " " + k)
                  .join(", ") +
                ")"
              : "") +
            (x.errors?.length
              ? " · " + esc(x.errors.length.toLocaleString()) + " scan notes"
              : "") +
            "</p>" +
            row(button("Export JSON", "initial-export")),
        );
      }
      case "initial-export":
        return output(JSON.stringify(c.scans[0], null, 1), "json");
      case "focus":
        c.focus = analysis(c).groups[i].ids;
        if (t)
          return modal(
            "Change focus",
            "Archive the current series before testing another group." +
              button("Archive series", "restart"),
          );
        return save(5);
      case "begin": {
        const strategy = strategies[+val("strategy")];
        if (strategy === "Regression" && !known())
          throw Error("Mark a known working profile first.");
        const focus =
          strategy === "Regression"
            ? analysis(c).changes
            : checkedIds("target");
        t = Trials.create(s, checkedIds("must"), focus, strategy);
        t.names = s.mods.map((m) => m.name);
        t.identifiers = s.mods.map((m) => m.workshop || m.id);
        c.test = t;
        c.status = "Testing";
        timeline(c, "Series started", {
          strategy,
          base: t.base,
          focus,
          scan: s.time,
        });
        break;
      }
      case "switch": {
        const mode = strategies[+val("strategy")];
        if (mode === "Regression" && !known())
          throw Error("A working profile is required.");
        if (mode === "Regression") t.focus = analysis(c).changes;
        t.strategy = mode;
        Trials.reset(t);
        timeline(c, "Switched strategy", mode);
        break;
      }
      case "retry":
        if (!t.history.length || t.invalid)
          throw Error("No valid previous trial.");
        Trials.reset(t);
        t.retry = t.history.at(-1).ids;
        t.paused = false;
        break;
      case "pause":
        t.paused = !t.paused;
        break;
      case "bulk":
        t.checked = [...document.querySelectorAll(".task")].map(
          (x) => +x.value,
        );
        break;
      case "copy": {
        const text =
          [...document.querySelectorAll(".task")]
            .map((x) => x.parentElement.innerText)
            .join("\n") || "No changes";
        try {
          await navigator.clipboard.writeText(text);
          toast("Changes copied.");
        } catch {
          return modal("Copy changes", pre(text));
        }
        return;
      }
      case "trial":
        return output(
          JSON.stringify(
            {
              name: c.problem,
              reason: p.reason,
              mods: t.names,
              identifiers: t.identifiers,
              target: p.ids,
              changes: Trials.diff(t, t.last, p.ids),
            },
            null,
            2,
          ),
        );
      case "list":
        return output(p.ids.map((j) => t.identifiers[j]).join("\n"), "txt");
      case "restore":
        return modal(
          "Restore original checklist",
          "Switch back to your original playset or restore these entries in order. Launcher files remain untouched." +
            pre(ordered(t, t.all)) +
            button("I restored this checklist", "restored"),
        );
      case "restored":
        dlg.close();
        t.last = t.all;
        Trials.reset(t);
        timeline(c, "Original checklist restored manually", t.all);
        break;
      case "manual": {
        if (t.verification === "Mismatch")
          throw Error("Reverify after correcting the differences.");
        if ([...document.querySelectorAll(".task")].some((x) => !x.checked))
          throw Error("Check each required change first.");
        return modal(
          "Confirm the actual configuration",
          "Check that only these entries are enabled in this order, and that versions and settings are unchanged." +
            pre(ordered(t, p.ids)) +
            button("I verified this list", "confirm", "", "primary"),
        );
      }
      case "confirm":
        dlg.close();
        t.verification = "Manually confirmed";
        timeline(c, "Manual verification", p.ids);
        break;
      case "apply": {
        // Back up the game's list, write this trial's target and verify it in one step.
        const r = await ModLists.write(
          p.ids,
          "Before trial " + (t.history.length + 1),
          { test: !d.modlist?.testing },
        );
        const x = (d.modlist ??= { off: [], keep: [], testing: null });
        x.testing ??= {
          backup: r.backup,
          order: Trials.active(s).map((j) => s.mods[j].path),
          checklist: g.order,
        };
        x.testing.offCount = t.all.length - p.ids.length;
        x.testing.time = Date.now();
        const delta = Trials.diff(t, t.last, p.ids);
        t.checked = [...delta.off, ...delta.on, ...delta.move];
        a = "verify";
      }
      // falls through
      case "verify":
      case "answer": {
        if (
          a === "answer" &&
          t.verification !== "Automatically verified" &&
          t.verification !== "Manually confirmed"
        )
          throw Error(
            "Verify or confirm the checklist before recording an outcome.",
          );
        const note = $("#observation")?.value.trim() || "";
        {
          const manual =
            a === "answer" && t.verification === "Manually confirmed";
          const fresh = await job("scan", {
            g: { ...g, order: undefined },
            deep: true,
          });
          const check = Trials.verify(s, fresh, p.ids);
          if (
            !manual &&
            a === "answer" &&
            JSON.stringify(t.checkedConfig) !== JSON.stringify(fresh.configs)
          )
            check.status = "Invalidated";
          t.checkedConfig = fresh.configs;
          t.check = check;
          t.verification =
            manual &&
            ["Unavailable", "Automatically verified"].includes(check.status)
              ? "Manually confirmed"
              : check.status;
          timeline(c, "Configuration check", check);
          if (check.status === "Invalidated") {
            t.invalid = true;
            c.status = "Invalidated by configuration changes";
          }
          if (
            a === "verify" ||
            check.status === "Invalidated" ||
            !["Automatically verified", "Manually confirmed"].includes(
              t.verification,
            )
          )
            break;
        }
        Trials.record(t, outcomes[i], note);
        c.status = Trials.plan(t).outcome;
        timeline(c, "Trial " + t.history.length, {
          result: outcomes[i],
          next: Trials.plan(t).reason,
          leading: analysis(c).groups[0]?.title,
        });
        break;
      }
      case "compare": {
        const a = t.history[+val("trialA")],
          b = t.history[+val("trialB")],
          z = Trials.diff(t, a.ids, b.ids);
        return modal(
          "Trial comparison",
          row(esc(a.result) + " → " + esc(b.result)) +
            pre({
              enable: z.on.map((i) => t.names[i]),
              disable: z.off.map((i) => t.names[i]),
              move: z.move.map((i) => t.names[i]),
              unchanged: z.keep.length + z.disabled.length,
            }),
        );
      }
      case "undo":
      case "rewind":
      case "correct": {
        const at = a === "undo" ? t.history.length - 1 : i;
        const replacement =
          a === "correct" ? outcomes[+val("correct" + i)] : null;
        return modal(
          "Recalculate from trial " + (at + 1),
          "This moves the selected observation and all later answers into the correction history. " +
            (replacement
              ? "Replacement • " + esc(replacement)
              : "The trial will be proposed again.") +
            button(
              "Recalculate",
              "revise",
              at * 10 + (replacement ? outcomes.indexOf(replacement) + 1 : 0),
            ),
        );
      }
      case "revise":
        dlg.close();
        Trials.revise(t, Math.floor(i / 10), outcomes[(i % 10) - 1]);
        c.status = Trials.plan(t).outcome;
        timeline(c, "Corrected answers", c.status);
        break;
      case "restart":
        archive();
        c.status = "Reviewing evidence";
        dlg.close();
        timeline(c, "Archived trial series", s.time);
        return save(5);
      case "summary": {
        const x = conclusions(c);
        return modal(
          "Investigation conclusion",
          panel(
            x.outcome,
            "<h3>" +
              esc(x.problem) +
              "</h3><p>" +
              esc(x.steps) +
              "</p><p>" +
              esc(x.explanation) +
              "</p><b>" +
              join(x.suspects) +
              "</b><p>" +
              join(x.support || []) +
              "</p><p>" +
              esc(x.contradictions?.join(" ")) +
              "</p>",
          ) +
            panel(
              "What to verify",
              esc(x.recommended) +
                "<p>" +
                esc(x.verification) +
                "</p>" +
                esc(x.uncertainty),
            ) +
            det(
              "Passing and failing configurations",
              pre(x.observations || []),
            ) +
            panel("Restore safely", esc(x.restore)) +
            row(
              button("Export history", "export"),
              button("Return to evidence", "backSummary"),
            ),
        );
      }
      case "backSummary":
        dlg.close();
        return go(12);
      case "export":
        return modal(
          "Private investigation export",
          "Includes paths, notes, log excerpts and full history. Keep private. For sharing use Reports." +
            button("Save private JSON", "private"),
        );
      case "private":
        dlg.close();
        return output(
          JSON.stringify({ ...c, conclusion: conclusions(c) }, null, 2),
        );
      case "working":
        return modal(
          "Confirm successful session",
          "Use this only after testing the scanned configuration successfully. A temporary trial may have a different active list. Restore or rescan first." +
            pre(
              ordered(
                {
                  names: s.mods.map((m) => m.name),
                  identifiers: s.mods.map((m) => m.id),
                },
                Trials.active(s),
              ),
            ) +
            button("This scanned list worked", "worked"),
        );
      case "worked":
        dlg.close();
        d.profiles.forEach((x) => (x.working = false));
        d.active = crypto.randomUUID();
        d.profiles.unshift({
          ...snapshot(s),
          id: d.active,
          working: true,
          name: "Working " + date(s.time),
          game: g.id,
          pins: g.pins,
        });
        timeline(c, "Marked scan working", s.time);
        break;
      case "finish":
        c.final = conclusions(c);
        c.closed = true;
        c.status = "Closed • " + c.final.outcome;
        delete d.caseId;
        return save(12);
    }
    await save();
  }
  function onSave(data) {
    const c = currentCase();
    if (c) {
      c.save = data;
      c.saveTime = s.time;
      timeline(c, "Save metadata", data);
    }
  }
  document.addEventListener("input", (e) => {
    if (e.target.id === "taskSearch")
      document
        .querySelectorAll(".task")
        .forEach(
          (x) =>
            (x.parentElement.style.display = x.parentElement.innerText
              .toLowerCase()
              .includes(e.target.value.toLowerCase())
              ? ""
              : "none"),
        );
    if (e.target.classList.contains("task")) {
      const t = currentCase().test;
      t.checked = checkedIds("task");
      if (!e.target.checked) {
        t.verification = "Unverified";
        render();
      }
      persistSoon();
    }
  });
  function reopen() {
    const c = currentCase();
    if (!c) return;
    if (c.test) {
      c.test.verification = "Unverified";
      delete c.test.check;
    }
    c.stale = true;
  }
  return {
    act,
    view,
    lab,
    onScan,
    onSave,
    onLog,
    summary,
    history,
    currentCase,
    reopen,
  };
})();
