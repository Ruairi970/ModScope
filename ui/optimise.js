"use strict";
// Optimise tab (Compatibility section). Read-only report: it suggests launcher changes
// and never edits mods, game files or launcher data. Uses app.js globals at call time.
const Optimise = (() => {
  const tones = {
    warning: ["Fix first", "High"],
    suggestion: ["Suggestion", "Moderate"],
    measured: ["Measured", "good"],
    info: ["For information", "Informational"],
  };
  const fmtSize = (n) =>
    n >= 1024 ** 3
      ? (n / 1024 ** 3).toFixed(2) + " GB"
      : n >= 1024 ** 2
        ? (n / 1024 ** 2).toFixed(1) + " MB"
        : Math.ceil(n / 1024) + " KB";
  const stale = (r) =>
    r.scanTime !== s.time ||
    (r.session || null) !== (d.sessions?.[0]?.time || null);
  function card(c, plain = false) {
    const [label, cls] = tones[c.tone] || tones.info;
    return (
      `<div class="panel optimise ${esc(c.tone)}"><h2>${esc(c.title)}</h2>` +
      `<p><span class="${cls}">${esc(label)}</span> · Confidence: ${esc(c.confidence)}</p>` +
      `<p><b>Why</b> ${esc(c.why)}</p>` +
      (c.evidence?.length
        ? `<details${c.tone === "measured" ? " open" : ""}><summary>Evidence (${c.evidence.length})</summary><ul>${c.evidence.map((x) => "<li>" + esc(x) + "</li>").join("")}</ul></details>`
        : "") +
      // Information-only Optimise cards carry no risk or undo line.
      (!plain || (c.risk && !/^(?:measured|informational)\.?$/i.test(c.risk))
        ? `<p><b>Risk</b> ${esc(c.risk)}</p>`
        : "") +
      (!plain || (c.undo && !/^nothing to undo\.?$/i.test(c.undo))
        ? `<p><b>How to undo</b> ${esc(c.undo)}</p>`
        : "") +
      "</div>"
    );
  }
  function view() {
    const r = d.optimise;
    const intro =
      "<p>Finds what slows this mod list down or makes it fragile: mods whose files are all overridden, duplicate content, large assets, mods that flood the logs, unmet load order rules and measured load time. ModScope only reads files. Every suggestion is a change you make in your launcher and can reverse there.</p>" +
      safety() +
      row(
        btn(
          r ? "Run again" : "Run Optimise report",
          "optimise-run",
          "",
          "primary",
        ),
        r ? btn("Export Markdown", "optimise-export", 0) : "",
        r ? btn("Export JSON", "optimise-export", 1) : "",
      ) +
      (d.sessions?.length
        ? ""
        : '<p class="note">Read the game logs in Diagnose → Crashes first to include log spam.</p>');
    if (!r) return panel("Optimise", intro) + tickView();
    const counts = Object.keys(tones)
      .map((t) => [t, r.cards.filter((c) => c.tone === t).length])
      .filter(([, n]) => n)
      .map(([t, n]) => n + " " + tones[t][0].toLowerCase())
      .join(" · ");
    return (
      panel(
        "Optimise",
        intro +
          `<p>${esc(r.files.toLocaleString())} files (${esc(fmtSize(r.bytes))}) read${r.elapsed >= 100 ? " in " + (r.elapsed / 1000).toFixed(1) + " s" : ""} on ${esc(date(r.time))}. ${esc(counts || "Nothing to suggest.")}</p>` +
          (stale(r)
            ? '<p class="Moderate">The scan or logs changed since this report. Run it again for current results.</p>'
            : "") +
          (r.notes.length
            ? `<details><summary>Not checked or limited (${r.notes.length})</summary><ul>${r.notes.map((x) => "<li>" + esc(x) + "</li>").join("")}</ul></details>`
            : ""),
      ) +
      r.cards.map((c) => card(c, true)).join("") +
      tickView()
    );
  }
  // ---- Tick Lab (CK3 only): read-only tick cost scan, guide and benchmarks ----
  const CK3 = "1158310";
  const isCk3 = () => String(s?.gameId || g?.id || "") === CK3;
  const RULES = {
    "iterator-in-pulse": "Global loop reached from a pulse",
    "self-refire": "Event that triggers itself (polling loop)",
    "runtime-error": "Script errors in error.log",
    "narrower-iterator": "Loop that could use a shorter list",
    "if-limit-in-iterator": "Loop whose whole body is one if",
    "global-iterator": "Loop over every character",
  };
  const fmt = (n, d = 1) => (n == null ? "—" : Number(n).toFixed(d));
  function guide() {
    return (
      "<details><summary>How to profile a save (nothing is automated in the game)</summary><ol>" +
      "<li>Copy the save you want to test and load the copy. Ironman saves cannot use the console.</li>" +
      "<li>Launch CK3 with <code>-debug_mode</code> (Irony or Steam launch options).</li>" +
      "<li>Open the console and run <code>timer_start</code>, then <code>performance_test 5 years</code>, then <code>timer_dump</code>.</li>" +
      "<li>Optional: <code>print_ai_timings</code> writes a CSV of AI timings; <code>Script.Profiling.Gui</code> shows time per script file and line on screen (CK3 1.19 has no file output for it).</li>" +
      "<li>Note how long <code>performance_test</code> took and add it below as a run. Repeat 3 times per setting, always from the same copy.</li>" +
      '</ol><p class="note">These command names were read from ck3.exe 1.19.0.6. Reading the timer_dump file automatically comes in a later update, once a real file has been captured.</p></details>'
    );
  }
  function benchView() {
    const runs = d.tickBench || [],
      sum = TickBench.summarise(runs),
      labels = [
        ...new Set([
          "baseline",
          "autosave yearly",
          ...runs.map((x) => x.label),
        ]),
      ];
    const verdicts = sum
      .filter((x) => x.label !== "baseline")
      .map((x) => {
        const c = TickBench.compare(runs, x.label);
        return (
          "<li><b>" +
          esc(x.label) +
          "</b>: " +
          esc(c.verdict) +
          ". " +
          esc(c.detail) +
          "</li>"
        );
      })
      .join("");
    return panel(
      "Tick Lab benchmark",
      "<p>Each run is the real time <code>performance_test 5 years</code> took from the same save copy. ModScope calls a change faster only when its median beats the baseline by more than the run-to-run spread. First comparison to try: autosave monthly (baseline) against yearly.</p>" +
        '<div class="row"><input id="tick-label" list="tick-labels" placeholder="Label" aria-label="Run label" value="baseline"><datalist id="tick-labels">' +
        labels.map((x) => '<option value="' + esc(x) + '">').join("") +
        "</datalist>" +
        input("tick-secs", "Elapsed seconds") +
        input("tick-avg", "Avg ms per tick (optional)") +
        input("tick-max", "Max ms per tick (optional)") +
        btn("Add run", "optimise-tick-add") +
        "</div>" +
        (sum.length
          ? table(
              [
                "Label",
                "Runs",
                "Median s",
                "Days per minute",
                "Spread",
                "Avg ms/tick",
                "Max ms/tick",
              ],
              sum
                .map((x) =>
                  tr([
                    esc(x.label),
                    x.runs + (x.enough ? "" : " (need 3)"),
                    fmt(x.medianSeconds),
                    fmt(x.daysPerMinute),
                    fmt(x.spread),
                    fmt(x.avgMs),
                    fmt(x.maxMs),
                  ]),
                )
                .join(""),
            ) +
            (verdicts ? "<ul>" + verdicts + "</ul>" : "") +
            "<details><summary>Runs (" +
            runs.length +
            ")</summary><ul>" +
            runs
              .map(
                (x, n) =>
                  "<li>" +
                  esc(x.label + " · " + x.seconds + " s · " + date(x.time)) +
                  " " +
                  btn("Remove", "optimise-tick-del", n) +
                  "</li>",
              )
              .join("") +
            "</ul></details>"
          : '<p class="note">No runs recorded yet.</p>'),
    );
  }
  function hitItem(h) {
    return (
      "<li><b>" +
      esc(h.title) +
      "</b> · " +
      esc(h.strength) +
      " · " +
      esc(h.modName || "Game or unknown") +
      " · <code>" +
      esc(h.file + (h.line ? ":" + h.line : "")) +
      "</code><br>" +
      esc(h.detail) +
      "</li>"
    );
  }
  function tickView() {
    if (!isCk3()) return "";
    const t = d.ticklab;
    const intro =
      "<p>Finds which mod's script is likely to cost the most time per game day at speeds 4 and 5. Tick Lab only reads mod files and logs. A static pattern alone proves no cost: a finding becomes <b>Fix first</b> only when a measured profile ranks its script in the top 50.</p>" +
      guide() +
      row(
        btn(
          t ? "Scan again" : "Run Tick Lab scan",
          "optimise-tick-run",
          "",
          t ? "" : "primary",
        ),
        t ? btn("Export Markdown", "optimise-tick-export", 0) : "",
        t ? btn("Export JSON", "optimise-tick-export", 1) : "",
      );
    if (!t) return panel("Tick Lab", intro) + benchView();
    const counts = Object.keys(RULES)
      .filter((k) => t.counts[k])
      .map((k) =>
        esc(t.counts[k].toLocaleString() + " " + RULES[k].toLowerCase()),
      )
      .join(" · ");
    const mods = (t.perMod || []).slice(0, 15);
    const groups = Object.keys(RULES)
      .map((k) => [k, t.hits.filter((h) => h.rule === k)])
      .filter(([, xs]) => xs.length)
      .map(
        ([k, xs]) =>
          "<details" +
          (k === "iterator-in-pulse" ? " open" : "") +
          "><summary>" +
          esc(RULES[k]) +
          " (" +
          xs.length +
          ")</summary><ul>" +
          xs.slice(0, 50).map(hitItem).join("") +
          "</ul>" +
          (xs.length > 50
            ? '<p class="note">' + (xs.length - 50) + " more in the export.</p>"
            : "") +
          "</details>",
      )
      .join("");
    const fixFirst = t.hits.filter((h) => h.tone === "warning");
    return (
      panel(
        "Tick Lab",
        intro +
          "<p>" +
          esc(
            t.files.toLocaleString() +
              " script files, " +
              t.objects.toLocaleString() +
              " objects read in " +
              (t.elapsed / 1000).toFixed(1) +
              " s on " +
              date(t.time) +
              ".",
          ) +
          " " +
          (counts || "No costly patterns found.") +
          "</p>" +
          (t.scanTime !== s.time
            ? '<p class="Moderate">The mod list changed since this scan. Scan again for current results.</p>'
            : "") +
          (fixFirst.length
            ? "<h3>Fix first</h3><ul>" +
              fixFirst.slice(0, 20).map(hitItem).join("") +
              "</ul>"
            : "") +
          (mods.length
            ? "<h3>Per mod (effective definitions only)</h3>" +
              table(
                [
                  "Mod",
                  "Global loops",
                  "From pulses",
                  "Self-refire",
                  "Shorter list",
                  "Pulse hooks",
                  "Script errors",
                ],
                mods
                  .map((m) =>
                    tr([
                      esc(m.name),
                      m["global-iterator"],
                      m["iterator-in-pulse"],
                      m["self-refire"],
                      m["narrower-iterator"],
                      m.hooks,
                      m["runtime-error"],
                    ]),
                  )
                  .join(""),
              )
            : "") +
          (t.pulses?.length
            ? "<details><summary>Pulse hooks per mod</summary><ul>" +
              t.pulses
                .map(
                  (p) =>
                    "<li><b>" +
                    esc(p.pulse) +
                    "</b>: " +
                    esc(
                      p.hooks.map((x) => x.name + " " + x.count).join(", ") ||
                        "none",
                    ) +
                    "</li>",
                )
                .join("") +
              "</ul></details>"
            : "") +
          groups +
          (t.notes.length
            ? "<details><summary>Not checked or limited (" +
              t.notes.length +
              ")</summary><ul>" +
              t.notes.map((x) => "<li>" + esc(x) + "</li>").join("") +
              "</ul></details>"
            : ""),
      ) +
      t.cards.map(card).join("") +
      benchView()
    );
  }
  function tickMarkdown(t) {
    if (!t) return "";
    const runs = d.tickBench || [];
    return (
      "\n# Tick Lab (Crusader Kings III)\n\n" +
      `${new Date(t.time).toISOString()} · ${t.files} script files · ${t.objects} objects\n\n` +
      "Static findings are For information until a measured profile ranks the script in the top 50.\n\n" +
      "## Per mod\n\n| Mod | Global loops | From pulses | Self-refire | Shorter list | Pulse hooks | Script errors |\n|---|---|---|---|---|---|---|\n" +
      (t.perMod || [])
        .map(
          (m) =>
            `| ${m.name} | ${m["global-iterator"]} | ${m["iterator-in-pulse"]} | ${m["self-refire"]} | ${m["narrower-iterator"]} | ${m.hooks} | ${m["runtime-error"]} |`,
        )
        .join("\n") +
      "\n\n" +
      Object.keys(RULES)
        .map((k) => [k, t.hits.filter((h) => h.rule === k)])
        .filter(([, xs]) => xs.length)
        .map(
          ([k, xs]) =>
            `## ${RULES[k]} (${xs.length})\n\n` +
            xs
              .map(
                (h) =>
                  `- ${h.tone === "warning" ? "**Fix first** " : ""}${h.title} · ${h.strength} · ${h.modName || "Game or unknown"} · \`${h.file}${h.line ? ":" + h.line : ""}\` · ${h.detail} (source: ${h.source})`,
              )
              .join("\n") +
            "\n",
        )
        .join("\n") +
      t.cards
        .map(
          (c) =>
            `\n## ${c.title}\n\n${tones[c.tone]?.[0] || c.tone} · Confidence: ${c.confidence}\n\n**Why** ${c.why}\n\n` +
            (c.evidence?.length
              ? c.evidence.map((x) => "- " + x).join("\n") + "\n\n"
              : "") +
            `**Risk** ${c.risk}\n\n**How to undo** ${c.undo}\n`,
        )
        .join("") +
      (runs.length
        ? "\n## Benchmark\n\n| Label | Runs | Median s | Days per minute | Spread |\n|---|---|---|---|---|\n" +
          TickBench.summarise(runs)
            .map(
              (x) =>
                `| ${x.label} | ${x.runs} | ${x.medianSeconds} | ${x.daysPerMinute} | ${x.spread} |`,
            )
            .join("\n") +
          "\n"
        : "") +
      (t.notes.length
        ? "\n## Tick Lab: not checked or limited\n\n" +
          t.notes.map((x) => "- " + x).join("\n") +
          "\n"
        : "")
    );
  }
  function exportAll(json) {
    if (json)
      return JSON.stringify(
        {
          ...(d.optimise || {}),
          ticklab: d.ticklab || null,
          tickBench: d.tickBench || [],
        },
        null,
        2,
      );
    return (
      (d.optimise ? markdown(d.optimise) : "# ModScope Optimise report\n") +
      tickMarkdown(d.ticklab)
    );
  }
  function markdown(r) {
    return (
      "# ModScope Optimise report\n\n" +
      `${s.game || g.name} · ${new Date(r.time).toISOString()} · ${r.files} files, ${fmtSize(r.bytes)}\n\n` +
      "ModScope only reads files. Every suggestion is a launcher change you can reverse.\n\n" +
      r.cards
        .map(
          (c) =>
            `## ${c.title}\n\n${tones[c.tone]?.[0] || c.tone} · Confidence: ${c.confidence}\n\n**Why** ${c.why}\n\n` +
            (c.evidence?.length
              ? c.evidence.map((x) => "- " + x).join("\n") + "\n\n"
              : "") +
            `**Risk** ${c.risk}\n\n**How to undo** ${c.undo}\n`,
        )
        .join("\n") +
      (r.notes.length
        ? "\n## Not checked or limited\n\n" +
          r.notes.map((x) => "- " + x).join("\n") +
          "\n"
        : "")
    );
  }
  async function act(a, i) {
    if (a === "run") {
      const last = d.sessions?.[0];
      d.optimise = await job("optimise", {
        s: {
          mods: s.mods,
          order: s.order,
          gameId: s.gameId || g.id,
          time: s.time,
        },
        session: last && { time: last.time, groups: last.groups },
        options: {
          logs: (last?.items || []).slice(0, 20).map((x) => x.file),
          folders: s.logs || [],
          history: d.optimise?.loadTimes || [],
        },
      });
      await persist();
      render();
      return toast("Optimise report ready. No files were changed.");
    }
    if ((a === "export" && d.optimise) || (a === "tick-export" && d.ticklab))
      return output(exportAll(i == 1), i == 1 ? "json" : "md");
    if (a === "tick-run") {
      const last = d.sessions?.[0];
      d.ticklab = await job("ticklab", {
        s: {
          mods: s.mods.map((m) => ({
            name: m.name,
            path: m.path,
            enabled: m.enabled,
            missing: m.missing,
            plugin: m.plugin,
          })),
          gameId: s.gameId || g.id,
          time: s.time,
          userDir: s.userDir?.path || null,
        },
        session: last && { time: last.time, groups: last.groups },
        options: {},
      });
      await persist();
      render();
      return toast("Tick Lab scan ready. No files were changed.");
    }
    if (a === "tick-add") {
      let r;
      try {
        r = TickBench.run({
          label: $("#tick-label")?.value,
          seconds: $("#tick-secs")?.value,
          avgMs: $("#tick-avg")?.value,
          maxMs: $("#tick-max")?.value,
        });
      } catch (e) {
        return toast(e.message);
      }
      d.tickBench = [...(d.tickBench || []), r];
      await persist();
      render();
      return toast("Run recorded.");
    }
    if (a === "tick-del") {
      d.tickBench = (d.tickBench || []).filter((_, n) => n != i);
      await persist();
      render();
    }
  }
  return { view, act, markdown };
})();
