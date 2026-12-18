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
  function card(c) {
    const [label, cls] = tones[c.tone] || tones.info;
    return (
      `<div class="panel optimise ${esc(c.tone)}"><h2>${esc(c.title)}</h2>` +
      `<p><span class="${cls}">${esc(label)}</span> · Confidence: ${esc(c.confidence)}</p>` +
      `<p><b>Why</b> ${esc(c.why)}</p>` +
      (c.evidence?.length
        ? `<details${c.tone === "measured" ? " open" : ""}><summary>Evidence (${c.evidence.length})</summary><ul>${c.evidence.map((x) => "<li>" + esc(x) + "</li>").join("")}</ul></details>`
        : "") +
      `<p><b>Risk</b> ${esc(c.risk)}</p>` +
      `<p><b>How to undo</b> ${esc(c.undo)}</p>` +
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
    if (!r) return panel("Optimise", intro);
    const counts = Object.keys(tones)
      .map((t) => [t, r.cards.filter((c) => c.tone === t).length])
      .filter(([, n]) => n)
      .map(([t, n]) => n + " " + tones[t][0].toLowerCase())
      .join(" · ");
    return (
      panel(
        "Optimise",
        intro +
          `<p>${esc(r.files.toLocaleString())} files (${esc(fmtSize(r.bytes))}) read in ${(r.elapsed / 1000).toFixed(1)} s on ${esc(date(r.time))}. ${esc(counts || "Nothing to suggest.")}</p>` +
          (stale(r)
            ? '<p class="Moderate">The scan or logs changed since this report. Run it again for current results.</p>'
            : "") +
          (r.notes.length
            ? `<details><summary>Not checked or limited (${r.notes.length})</summary><ul>${r.notes.map((x) => "<li>" + esc(x) + "</li>").join("")}</ul></details>`
            : ""),
      ) + r.cards.map(card).join("")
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
    if (a === "export" && d.optimise)
      return output(
        i == 1 ? JSON.stringify(d.optimise, null, 2) : markdown(d.optimise),
        i == 1 ? "json" : "md",
      );
  }
  return { view, act, markdown };
})();
