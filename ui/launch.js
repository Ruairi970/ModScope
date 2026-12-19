"use strict";
// Launch speed tab (Compatibility section). Works for every supported game.
// Measures launches (what limited each stretch of loading: the game's own
// processing, the disk, or antivirus scanning), compares launches by label, and
// checks this PC for settings that slow any mod list down. Nothing changes unless
// the user presses a fix button, and each fix has an undo.
// Uses app.js globals (d, s, g, call, render, toast, esc, btn, row, panel, ...).
const Launch = (() => {
  const GB = 1024 ** 3;
  const size = (n) =>
    n >= GB
      ? (n / GB).toFixed(1) + " GB"
      : Math.round((n || 0) / 1024 ** 2) + " MB";
  const secs = (n) =>
    n == null
      ? "—"
      : n >= 60
        ? Math.floor(n / 60) + " min " + (Math.round(n) % 60) + " s"
        : Math.round(n) + " s";
  const AREAS = {
    engine: "Game processing",
    disk: "Disk",
    antivirus: "Antivirus",
    waiting: "Waiting",
    light: "Light load",
  };
  const TONES = {
    warning: ["Fix first", "High"],
    suggestion: ["Suggestion", "Moderate"],
    ok: ["OK", "good"],
    info: ["For information", "Informational"],
  };
  const st = () => (d.launch ??= { label: "", base: "", change: "" });
  const gameId = () => String(s?.gameId || g?.id || "");
  const direct = () => ["1158310", "268500"].includes(gameId());
  const letterOf = (x) => (String(x || "").match(/^([A-Za-z]):[\\/]/) || [])[1];
  const modPaths = () =>
    (s?.mods || [])
      .filter((m) => m.path && m.enabled !== false && !m.missing)
      .map((m) => m.path);
  const drives = () => [
    ...new Set(
      [g?.dir, s?.userDir, ...modPaths()]
        .map(letterOf)
        .filter(Boolean)
        .map((x) => x.toUpperCase()),
    ),
  ];
  // Runs of this game. Runs from before this tab carry no game and were CK3.
  const mine = (runs) =>
    (runs || []).filter((r) =>
      r.game ? r.game === gameId() : gameId() === "1158310",
    );

  let poll = null;
  function watch() {
    clearTimeout(poll);
    poll = setTimeout(async () => {
      if (page !== 17 || !d) return;
      let x = st(),
        was = x.measure?.live?.running;
      x.measure = await call("measure-status");
      if (!busy) render();
      if (x.measure.live?.running) watch();
      else if (was) toast("Measurement finished.");
    }, 2000);
  }
  function load() {
    let x = st();
    if (x.loading || x.measure) return;
    x.loading = true;
    call("measure-status")
      .then((m) => {
        x.measure = m;
        if (m.live?.running) watch();
        if (page === 17 && !busy) render();
      })
      .catch(() => {})
      .finally(() => (x.loading = false));
  }

  function bar(totals, total) {
    let parts = Object.entries(AREAS)
      .map(([k, name]) => [k, name, null, totals?.[k] || 0])
      .filter(([, , , v]) => v > 0);
    if (!parts.length || !total) return "";
    return (
      '<div class="launch-bar" role="img" aria-label="' +
      esc(
        parts
          .map(
            ([, name, , v]) => name + " " + Math.round((100 * v) / total) + "%",
          )
          .join(", "),
      ) +
      '">' +
      parts
        .map(
          ([k, name, , v]) =>
            `<span class="l-${k}" data-w="${((100 * v) / total).toFixed(1)}" title="${esc(name)}: ${esc(secs(v))}"></span>`,
        )
        .join("") +
      "</div>" +
      '<p class="launch-legend">' +
      parts
        .map(
          ([k, name, , v]) =>
            `<span><i class="l-${k}"></i>${esc(name)} ${esc(secs(v))} (${Math.round((100 * v) / total)}%)</span>`,
        )
        .join(" ") +
      "</p>"
    );
  }
  const area = (k) => (k ? AREAS[k] || k : "—");
  const num = (x, unit = "") => (x == null ? "—" : x + unit);

  function lastView(r) {
    if (!r) return "";
    let total = LaunchCompare.toMenu(r) ?? r.duration;
    let rows = r.phases?.length
      ? r.phases
      : LaunchCompare.segments(r.buckets || []).map((x) => ({
          ...x,
          name: secs(x.start) + " to " + secs(x.start + x.seconds),
        }));
    let body =
      `<p><b>${esc(r.label)}</b>, ${esc(date(r.time))}: ${r.menuAt != null ? "main menu after " + esc(secs(r.menuAt)) + " (from the game's log)" : r.timeToIdle != null ? "idle at the menu after " + esc(secs(r.timeToIdle)) : "ended: " + esc(r.ended)}. Commit peak ${esc(size(r.commitPeak))}, ${esc(size(r.read))} read${r.cores ? ", " + r.cores + " logical processors" : ""}.</p>` +
      (r.totals
        ? bar(r.totals, total)
        : '<p class="muted">This run was measured before ModScope recorded what limited each stretch. Measure again to see it.</p>');
    if (rows.length && r.totals)
      body += table(
        [
          r.phases?.length ? "Phase" : "Stretch",
          "Time",
          "Limited by",
          "Game CPU (cores)",
          "Game reads MB/s",
          "Disk busy",
          "Antivirus (cores)",
        ],
        rows
          .map((x) =>
            tr([
              esc(x.name),
              esc(secs(x.seconds)),
              esc(area(x.label)),
              esc(num(x.cpu)),
              esc(num(x.read)),
              esc(num(x.disk, "%")),
              esc(num(x.av)),
            ]),
          )
          .join(""),
      );
    let notes = [];
    if (r.logEnded != null)
      notes.push(
        "The game's log stopped " +
          secs(r.logEnded) +
          " in, so the rest is one stretch." +
          (r.dupLoc > 1000
            ? " " +
              r.dupLoc.toLocaleString() +
              " of its lines were duplicate localisation warnings, which fill the log early."
            : ""),
      );
    if (r.totals && r.av == null && !r.buckets?.some((b) => b.av != null))
      notes.push("No antivirus process was found to measure.");
    if (r.buckets?.length && !r.buckets.some((b) => b.disk != null))
      notes.push(
        "Disk busy time was not available, so disk limits were judged from the game's read rate.",
      );
    body += notes.map((n) => '<p class="note">' + esc(n) + "</p>").join("");
    body +=
      "<details><summary>How each stretch is labelled</summary><ul>" +
      "<li><b>Antivirus</b>: antivirus processes used half a core or more, at least a third as much as the game.</li>" +
      "<li><b>Disk</b>: the busiest drive the game reads from was busy 60% of the time or more (or the game read 150 MB/s or more when busy time is unavailable).</li>" +
      "<li><b>Game processing</b>: the game used 0.8 cores or more while the disk had spare time. Only less script or a faster processor shortens this.</li>" +
      "<li><b>Waiting</b>: little CPU and an idle disk, for example the game waiting on a launcher or network login.</li>" +
      "</ul></details>";
    return panel("What limited the last launch", body);
  }

  function measureView() {
    let x = st(),
      m = x.measure,
      live = m?.live,
      runs = mine(m?.runs);
    let body =
      "<p>Measure the next launch: ModScope samples the game every 2 seconds (its processor time, memory and reads), the processor time of antivirus programs, and how busy each drive the game reads from is. It stops after 60 seconds of idle processor at the main menu, when the game closes, or when you press Stop. It reads counters only.</p>" +
      (m && !m.windows
        ? '<p class="Moderate">Measuring needs Windows.</p>'
        : "") +
      row(
        `<input id="launch-label" aria-label="Run label" placeholder="Label, for example baseline or exclusion" value="${esc(x.label || "")}">`,
        live?.running
          ? btn("Stop", "launch-stop", "", "primary")
          : (direct()
              ? btn("Start game and measure", "launch-measure", 0, "primary")
              : "") +
              btn(
                "Start through Steam and measure",
                "launch-measure",
                2,
                direct() ? "" : "primary",
              ) +
              btn("Measure when I start it", "launch-measure", 1),
        btn("Refresh", "launch-refresh"),
      ) +
      (live?.running
        ? `<p>${esc(live.label)}: ${live.found ? "running for " + secs(live.elapsed) + ", game " + num(live.cpu) + " cores" + (live.av != null ? ", antivirus " + live.av + " cores" : "") + ", commit peak " + size(live.commitPeak) + (live.idle ? ", idle for " + live.idle + " s" : "") : "waiting for " + esc(live.exe || "the game") + "…"}</p>`
        : "") +
      '<p class="note">Measure the same way each time. The first launch after a restart or an update reads more from disk, so compare runs made the same way, and measure at least two of each.</p>';
    return (
      panel("Measure a launch", body) + lastView(runs[0]) + compareView(runs)
    );
  }

  function compareView(runs) {
    if (!runs.length) return "";
    let x = st();
    let sum = LaunchCompare.summarise(runs),
      labels = sum.map((y) => y.label);
    if (!labels.includes(x.base)) x.base = labels.at(-1) || "";
    if (!labels.includes(x.change))
      x.change = labels.find((l) => l !== x.base) || "";
    let verdict = "";
    if (labels.length > 1 && x.change && x.base !== x.change) {
      let c = LaunchCompare.compare(runs, x.change, x.base);
      verdict = `<p><b>${esc(x.change)}</b> against <b>${esc(x.base)}</b>: ${esc(c.verdict)}. ${esc(c.detail)}</p>`;
    }
    const pickL = (id, v) =>
      `<select id="${id}" aria-label="${id === "launch-base" ? "Baseline" : "Change"}">` +
      labels
        .map((l) => `<option${l === v ? " selected" : ""}>${esc(l)}</option>`)
        .join("") +
      "</select>";
    return panel(
      "Launches",
      (labels.length > 1
        ? row(
            "Compare",
            pickL("launch-change", x.change),
            "with",
            pickL("launch-base", x.base),
            btn("Compare", "launch-compare"),
          ) + verdict
        : "") +
        table(
          [
            "Run",
            "Started",
            "To main menu",
            "Game processing",
            "Disk",
            "Antivirus",
            "Commit peak",
            "Read",
            "",
          ],
          runs
            .map((r, i) =>
              tr([
                esc(r.label),
                esc(date(r.time)),
                esc(secs(LaunchCompare.toMenu(r))) +
                  (LaunchCompare.toMenu(r) == null
                    ? " (" + esc(r.ended) + ")"
                    : ""),
                esc(secs(r.totals?.engine)),
                esc(secs(r.totals?.disk)),
                esc(secs(r.totals?.antivirus)),
                size(r.commitPeak),
                size(r.read),
                btn("Delete", "launch-delete", i),
              ]),
            )
            .join(""),
        ),
    );
  }

  function checkCard(c) {
    let [tone, cls] = TONES[c.tone] || TONES.info;
    let x = st();
    let done = (x.checks?.changes || []).find(
      (y) => y.id && c.fixes?.some((f) => f.id === y.id),
    );
    return (
      `<div class="panel optimise ${esc(c.tone)}"><h2>${esc(c.title)}</h2>` +
      `<p><span class="${cls}">${esc(tone)}</span></p>` +
      `<p>${esc(c.why)}</p>` +
      (c.evidence?.length
        ? `<details${c.tone === "warning" ? " open" : ""}><summary>Evidence (${c.evidence.length})</summary><ul>${c.evidence.map((e) => "<li>" + esc(e) + "</li>").join("")}</ul></details>`
        : "") +
      (c.risk ? `<p><b>Risk</b> ${esc(c.risk)}</p>` : "") +
      (c.fixes || [])
        .map(
          (f) =>
            `<p><b>Command</b> <code>${esc(f.command)}</code>${f.admin ? " (needs administrator)" : ""}</p>` +
            (f.undo
              ? `<p><b>How to undo</b> <code>${esc(f.undo)}</code></p>`
              : "") +
            row(
              btn(
                f.admin ? f.label + " (Windows asks first)" : f.label,
                "launch-fix",
                fixAt(f.id),
                c.tone === "warning" ? "primary" : "",
              ),
              btn("Copy command", "launch-copy", fixAt(f.id)),
              done && done.id === f.id && !done.undo && done.ok
                ? btn("Undo", "launch-undo", fixAt(f.id))
                : "",
            ),
        )
        .join("") +
      "</div>"
    );
  }

  function checksView() {
    let x = st(),
      c = x.checks;
    let body =
      "<p>Checks this PC for settings that slow every launch, whatever the mod list: antivirus scanning, slow drives, memory limits and power settings. Checking only reads. A fix runs only when you press its button, and Windows shows its own administrator prompt first where one is needed.</p>" +
      row(
        btn(
          c ? "Check again" : "Check this PC",
          "launch-check",
          "",
          c ? "" : "primary",
        ),
      ) +
      (c && !c.windows
        ? '<p class="Moderate">The checks need Windows. Only the save folder was checked.</p>'
        : "") +
      (c ? '<p class="muted">Checked ' + esc(date(c.time)) + ".</p>" : "");
    let changes = (c?.changes || []).slice(0, 10);
    return (
      panel("Check this PC", body) +
      (c?.cards || [])
        .slice()
        .sort(
          (a, b) =>
            Object.keys(TONES).indexOf(a.tone) -
            Object.keys(TONES).indexOf(b.tone),
        )
        .map(checkCard)
        .join("") +
      (changes.length
        ? panel(
            "Changes ModScope made",
            table(
              ["When", "Change", "Result", "Command"],
              changes
                .map((y) =>
                  tr([
                    esc(date(y.time)),
                    esc((y.undo ? "Undo: " : "") + (y.label || y.id)),
                    esc(y.ok ? "Done" : "Not run"),
                    "<code>" + esc(y.command) + "</code>",
                  ]),
                )
                .join(""),
            ),
          )
        : "")
    );
  }

  function view() {
    load();
    // The page's security policy blocks inline style attributes, so bar widths
    // are set through the DOM once the view is on screen.
    queueMicrotask(() =>
      document
        .querySelectorAll(".launch-bar span[data-w]")
        .forEach((x) => (x.style.width = x.dataset.w + "%")),
    );
    return (
      panel(
        "Launch speed",
        "<p>Find out what makes this game slow to reach its main menu on this PC, and fix what can be fixed without removing any mod or content. Measure a launch to see which stretches were held up by the game's own processing, the disk or antivirus scanning, then check this PC for settings that cause them.</p>",
      ) +
      measureView() +
      checksView()
    );
  }

  // Buttons carry a number, so fixes are addressed by their place in this list.
  const fixList = () =>
    (st().checks?.cards || []).flatMap((c) => c.fixes || []);
  const fixAt = (id) => fixList().findIndex((f) => f.id === id);

  async function act(a, i) {
    const x = st();
    if (a === "measure") {
      let runs = mine(x.measure?.runs);
      x.label =
        $("#launch-label")?.value.trim() ||
        (runs.length ? "Run " + (runs.length + 1) : "Baseline");
      await call("measure-start", {
        label: x.label,
        mode: i === 1 ? "wait" : i === 2 ? "steam" : "direct",
        g: { id: g.id, dir: g.dir },
        userDir: s?.userDir || "",
        drives: drives(),
      });
      x.measure = await call("measure-status");
      render();
      watch();
      return toast(
        i === 1
          ? "Start the game now. ModScope is watching for it."
          : "Game starting. Measuring.",
      );
    }
    if (a === "stop") {
      await call("measure-stop");
      x.measure = await call("measure-status");
      return render();
    }
    if (a === "refresh") {
      x.measure = await call("measure-status");
      if (x.measure.live?.running) watch();
      return render();
    }
    if (a === "delete") {
      let r = mine(x.measure?.runs)[i];
      if (!r) return;
      await call("measure-delete", r.id);
      x.measure = await call("measure-status");
      return render();
    }
    if (a === "compare") {
      x.base = $("#launch-base")?.value || x.base;
      x.change = $("#launch-change")?.value || x.change;
      return render();
    }
    if (a === "check") {
      busy = true;
      try {
        toast("Checking this PC…");
        x.checks = await call("launch-checks", {
          g: { id: g.id, dir: g.dir, name: g.name },
          userDir: s?.userDir || "",
          mods: modPaths(),
        });
      } finally {
        busy = false;
      }
      render();
      return toast("Checked. Nothing was changed.");
    }
    if (a === "copy") {
      let f = fixList()[i];
      if (!f) return;
      await navigator.clipboard.writeText(f.command);
      return toast(
        "Command copied. Paste it into PowerShell" +
          (f.admin ? " opened as administrator." : "."),
      );
    }
    if (a === "fix" || a === "undo") {
      let id = fixList()[i]?.id;
      if (!id) return;
      x.checks.changes = await call("launch-fix", { id, undo: a === "undo" });
      x.checks = await call("launch-checks", {
        g: { id: g.id, dir: g.dir, name: g.name },
        userDir: s?.userDir || "",
        mods: modPaths(),
      });
      render();
      return toast(
        a === "undo"
          ? "Undone."
          : "Done. Measure a launch to see the difference.",
      );
    }
  }
  return { view, act, st };
})();
