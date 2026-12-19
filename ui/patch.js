"use strict";
// Patch Builder tab (Compatibility section). Experimental. Builds a separate
// compatibility patch mod in a new folder the user chooses; never edits mods, game
// files or launcher data, and never installs or enables the patch. Uses app.js
// globals (d, s, g, state, job, render, persist, ...) at call time.
const Patch = (() => {
  const GAMES = { 1158310: "ck3", 294100: "rimworld", 268500: "xcom" };
  const tiers = {
    Safe: [
      "Safe",
      "good",
      "Every change from every mod is kept. Pre-selected.",
    ],
    Assisted: [
      "Assisted",
      "Moderate",
      "You choose. Off until you select it and answer every choice.",
    ],
  };
  const st = () =>
    (d.patch ??= {
      plan: null,
      selected: [],
      choices: {},
      built: [],
      result: null,
      status: null,
    });
  function install(r) {
    const user = s.userDir?.path;
    return {
      ck3:
        "Copy the folder and the .mod file next to it into " +
        (user ? user + "/mod" : "your Crusader Kings III mod folder") +
        ". In the launcher, add the patch to a copy of your playset and move it to the end.",
      rimworld:
        "Copy the folder into " +
        (g.dir ? g.dir + "/Mods" : "RimWorld's Mods folder") +
        ". Enable it after every mod it names, in a copy of your mod list.",
      xcom: "Copy the folder into your XCOM 2 Mods folder and enable it in the launcher. Start the game once, then press Check patches here to confirm each value was applied.",
    }[r.game];
  }
  // Choices name their providers by mod id (often a Workshop number): show names.
  let names = { mods: null, map: null };
  const modName = (id) => {
    if (names.mods !== s.mods) {
      names = { mods: s.mods, map: new Map() };
      for (const m of s.mods)
        for (const k of [m.id, m.workshop].filter(Boolean))
          if (!names.map.has(String(k))) names.map.set(String(k), m.name);
    }
    return names.map.get(String(id)) || id;
  };
  const who = (o) => o.mods.map(modName).join(", ");
  function choiceRow(op, c) {
    const cur = st().choices[op.id]?.[c.key] ?? "";
    const opts = [["", "Choose…"]];
    for (const o of c.options)
      opts.push([
        o.mods[0],
        (o.text == null ? "Remove it" : "Use") +
          " • " +
          who(o) +
          (o.current ? " (game uses this now)" : ""),
      ]);
    if (c.base != null) opts.push(["base", "Keep the game's version"]);
    return (
      `<div class="panel"><b>${esc(c.key)}</b> ` +
      `<select data-patch-choice="${esc(op.id)}" data-key="${esc(c.key)}" aria-label="Choice for ${esc(c.key)}">` +
      opts
        .map(
          ([v, t]) =>
            `<option value="${esc(v)}" ${v === cur ? "selected" : ""}>${esc(t)}</option>`,
        )
        .join("") +
      "</select>" +
      (c.base != null
        ? "<details><summary>Game's version</summary>" +
          pre(c.base) +
          "</details>"
        : "") +
      c.options
        .map(
          (o) =>
            "<details><summary>" +
            esc(who(o)) +
            "</summary>" +
            pre(o.text ?? "(removed)") +
            "</details>",
        )
        .join("") +
      "</div>"
    );
  }
  // What each mod changed, what the patch keeps and why the tier: from the
  // plan's per-entry explanation (core/patch/plan.js explain()).
  const STATES = {
    merged: "Merged field by field",
    single: "One mod's change",
    conflict: "Your choice",
    removal: "Your choice (a mod removed it)",
    union: "Hooks combined",
  };
  function explainView(op) {
    const list = op.explain || [];
    if (!list.length) return "";
    const why =
      op.tier === "Safe"
        ? "Safe: every change each mod made, compared with the common original, is kept, and the build checks it again from the files."
        : op.counts?.open
          ? "Assisted: two mods changed the same thing differently, or one removed it, so you choose."
          : "Assisted: " +
            (op.warnings[0] || "a change needs your confirmation.");
    return (
      "<details><summary>What each mod changed (" +
      list.length +
      (list.length >= 40 ? "+" : "") +
      ")</summary>" +
      '<p class="muted">' +
      esc(why) +
      "</p>" +
      list
        .map(
          (e) =>
            '<div class="panel"><b>' +
            esc(e.key) +
            "</b> • " +
            esc(STATES[e.state] || e.state) +
            (e.changes.length
              ? "<ul>" +
                e.changes
                  .map(
                    (c) =>
                      "<li>" +
                      esc(
                        c.kind +
                          " " +
                          c.path +
                          " (" +
                          c.mods.map(modName).join(", ") +
                          ")",
                      ) +
                      "</li>",
                  )
                  .join("") +
                "</ul>"
              : "") +
            (e.mods.length
              ? "<ul>" +
                e.mods
                  .map(
                    (m) =>
                      "<li>" +
                      esc(
                        m.mods.map(modName).join(", ") +
                          ": " +
                          (m.what.join("; ") || "same as the original"),
                      ) +
                      "</li>",
                  )
                  .join("") +
                "</ul>"
              : "") +
            (e.why
              ? '<p class="muted">Not merged: ' + esc(e.why) + "</p>"
              : "") +
            (e.diff
              ? "<details><summary>Diff: game now → patch</summary>" +
                pre(e.diff) +
                "</details>"
              : "") +
            "</div>",
        )
        .join("") +
      "</details>"
    );
  }
  function opView(op, i) {
    const on = st().selected.includes(op.id),
      [label, cls] = tiers[op.tier];
    return panel(
      op.title,
      row(
        `<span class="${cls}">${label}</span>`,
        '<span class="grow">' +
          esc(op.inputs.map((x) => x.name).join(" + ")) +
          "</span>",
        btn(on ? "Selected" : "Select", "patch-toggle", i, on ? "primary" : ""),
      ) +
        "<p>" +
        esc(op.reason) +
        (op.kind === "ck3.hide"
          ? ""
          : " " +
            op.counts.total +
            " entries, " +
            op.counts.combined +
            " combined from one mod" +
            (op.counts.merged
              ? ", " + op.counts.merged + " merged field by field"
              : "") +
            (op.counts.open
              ? ", " + op.counts.open + " need your choice"
              : "") +
            ".") +
        "</p>" +
        (op.rule
          ? '<p class="muted">Game rule: ' + esc(op.rule) + "</p>"
          : "") +
        op.warnings
          .map((w) => '<p class="Moderate">' + esc(w) + "</p>")
          .join("") +
        explainView(op) +
        (op.choices.length
          ? op.choices.map((c) => choiceRow(op, c)).join("")
          : ""),
    );
  }
  function statusView() {
    const list = st().status;
    if (!list?.length) return "";
    return panel(
      "Patches",
      list
        .map(
          (x, i) =>
            row(
              `<span class="${x.state === "Current" ? "good" : "High"}">${esc(x.state)}</span>`,
              '<span class="grow">' + esc(x.dir) + "</span>",
              x.state === "Unreadable"
                ? ""
                : btn("Remove patch", "patch-remove", i),
            ) +
            (x.reasons?.length
              ? "<ul>" +
                x.reasons
                  .slice(0, 12)
                  .map((r) => "<li>" + esc(r) + "</li>")
                  .join("") +
                "</ul>"
              : "") +
            (x.outcome?.length
              ? "<ul>" +
                x.outcome
                  .map(
                    (o) =>
                      "<li>" +
                      esc(
                        (o.key ? o.key + ": " : "") + o.state + ". " + o.detail,
                      ) +
                      "</li>",
                  )
                  .join("") +
                "</ul>"
              : ""),
        )
        .join("") +
        (list.some((x) => x.state === "Stale")
          ? "<p>A mod the patch was built from has changed. Rebuild before playing.</p>"
          : ""),
    );
  }
  function resultView() {
    const r = st().result;
    if (!r) return "";
    const checks =
      "<ul>" +
      r.checks
        .map(
          (c) =>
            `<li class="${c.ok ? "good" : c.skipped ? "Moderate" : "High"}">${esc((c.ok ? "Passed: " : c.skipped ? "Not checked: " : "Failed: ") + c.name + ". " + c.detail)}</li>`,
        )
        .join("") +
      "</ul>";
    return r.ok
      ? panel(
          "Patch built",
          "<p>" +
            esc(
              r.operations +
                (r.operations === 1 ? " operation" : " operations") +
                " written to " +
                r.dir,
            ) +
            "</p><p>" +
            esc(install(r)) +
            "</p>" +
            checks,
        )
      : panel(
          "Patch not built",
          "<p>A verification check failed, so the patch was deleted and nothing was offered.</p>" +
            checks,
        );
  }
  function view() {
    const supported = GAMES[s.gameId || g.id];
    const intro =
      "<p>Builds a separate compatibility patch mod that combines changes from mods that overwrite each other's files, settings or definitions. ModScope never edits your mods, game or launcher files. The patch goes into a new folder you choose; you copy it into place yourself, and deleting it returns everything to how it was.</p>" +
      '<p class="note">Experimental. Patches are checked automatically but have not been validated in game for every case. Test on a copy of your playset and saves.</p>';
    if (!supported)
      return panel(
        "Patch Builder",
        intro +
          "<p>Patches are available for Crusader Kings III, RimWorld and XCOM 2. For this game, use the Findings and Optimise tabs.</p>",
      );
    if (!state.patchBuilder)
      return panel(
        "Patch Builder",
        intro +
          row(btn("Turn on Patch Builder", "patch-enable", "", "primary")),
      );
    const p = st().plan;
    const tiger =
      supported === "ck3"
        ? row(
            '<span class="grow">' +
              esc(
                st().tiger
                  ? "ck3-tiger checks each build: " + st().tiger
                  : "Optional: point ModScope at your ck3-tiger executable (github.com/amtep/tiger, v1.19.0 for CK3 1.19) to validate each build in your playset's context. ModScope never downloads it.",
              ) +
              "</span>",
            btn(
              st().tiger ? "Change ck3-tiger" : "Choose ck3-tiger",
              "patch-tiger",
            ),
            st().tiger ? btn("Stop using it", "patch-tiger-clear") : "",
          )
        : "";
    const head = panel(
      "Patch Builder",
      intro +
        row(
          btn(p ? "Plan again" : "Plan a patch", "patch-plan", "", "primary"),
          p ? btn("Build patch", "patch-build") : "",
          btn("Check patches", "patch-status"),
        ) +
        tiger,
    );
    if (!p) return head + statusView() + resultView();
    const stale =
      p.time !== s.time
        ? '<p class="Moderate">This plan is from an older scan. Plan again.</p>'
        : "";
    // Object-level operations can number in the hundreds: one group per folder.
    const groups = new Map();
    p.ops.forEach((op, i) => {
      const k = op.kind === "ck3.object" ? op.meta.root : "";
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(opView(op, i));
    });
    const ops = p.ops.length
      ? [...groups]
          .map(([k, list]) =>
            k
              ? "<details" +
                (list.length <= 8 ? " open" : "") +
                "><summary>Objects in " +
                esc(k) +
                " (" +
                list.length +
                ")</summary>" +
                list.join("") +
                "</details>"
              : list.join(""),
          )
          .join("")
      : panel(
          "Nothing to patch",
          "<p>No conflicts in this scan can be combined into a patch.</p>",
        );
    const report = p.report.length
      ? panel(
          "Not patched (" + p.report.length + ")",
          "<details><summary>Why these are left alone</summary><ul>" +
            p.report
              .slice(0, 300)
              .map(
                (x) =>
                  "<li>" +
                  esc(x.target + " • " + x.tier + ": " + x.reason) +
                  "</li>",
              )
              .join("") +
            "</ul></details>",
        )
      : "";
    const load = p.load?.length
      ? panel(
          "Load time",
          p.load
            .map(
              (x) =>
                "<p><strong>" +
                esc(x.title) +
                "</strong>. " +
                esc(x.detail) +
                ' <span class="muted">(' +
                esc(x.basis) +
                ")</span></p>",
            )
            .join(""),
        )
      : "";
    const objs = p.objects?.length
      ? panel(
          "Who wins each object (" + p.objects.length + ")",
          "<p>Objects that several mods define in different files. The game does not combine them: the rule for the folder decides, by file name order across the game and every mod, not by playset order alone.</p>" +
            "<details><summary>Show the definition the game uses for each</summary><ul>" +
            p.objects
              .slice(0, 400)
              .map(
                (x) =>
                  "<li>" +
                  esc(
                    x.type +
                      " " +
                      x.key +
                      " • " +
                      x.rule +
                      " • game uses " +
                      (x.winner || "all copies") +
                      (x.patch ? " • patch: " + x.patch : "") +
                      (x.note ? " • " + x.note : ""),
                  ) +
                  "</li>",
              )
              .join("") +
            "</ul></details>",
        )
      : "";
    return (
      head + resultView() + statusView() + stale + ops + objs + load + report
    );
  }
  // The plan and status read the mod list and the Files and Definitions findings,
  // not the whole scan. A build keeps the whole scan: its check compares findings.
  const lite = (findings = true) => ({
    ...s,
    findings: findings
      ? s.findings.filter((f) => ["Files", "Definitions"].includes(f.category))
      : [],
  });
  async function act(a, i) {
    const x = st();
    if (a === "enable") {
      state.patchBuilder = true;
      await storage("settings", state);
      return render();
    }
    if (a === "plan") {
      x.plan = await job("patch-plan", { s: lite() });
      x.selected = x.plan.ops.filter((o) => o.tier === "Safe").map((o) => o.id);
      x.choices = {};
      x.result = null;
      await persist();
      render();
      return toast(
        x.plan.ops.length + " operations planned. No files were changed.",
      );
    }
    if (a === "tiger") {
      const path = await file();
      if (!path) return;
      x.tiger = path;
      await persist();
      return render();
    }
    if (a === "tiger-clear") {
      delete x.tiger;
      await persist();
      return render();
    }
    if (a === "toggle") {
      const id = x.plan.ops[i].id;
      x.selected = x.selected.includes(id)
        ? x.selected.filter((y) => y !== id)
        : [...x.selected, id];
      await persist();
      return render();
    }
    if (a === "build") {
      for (const id of x.selected) {
        const op = x.plan.ops.find((o) => o.id === id);
        if (op.choices.some((c) => !x.choices[id]?.[c.key]))
          throw Error(
            "Answer every choice for " + op.title + ", or unselect it.",
          );
      }
      const parent = await pick();
      if (!parent) return;
      x.result = await job("patch-build", {
        s,
        path: {
          parent,
          selected: x.selected,
          choices: x.choices,
          inputs: Object.fromEntries(
            x.plan.ops.map((o) => [o.id, o.inputs.map((y) => y.h)]),
          ),
          ...(x.tiger && { tiger: x.tiger }),
        },
      });
      if (x.result.ok)
        x.built = [...new Set([x.result.dir, ...x.built])].slice(0, 20);
      await persist();
      render();
      return toast(
        x.result.ok
          ? "Patch built and verified. Copy it into place when ready."
          : "Verification failed. Nothing was kept.",
      );
    }
    if (a === "status") {
      x.status = await job("patch-status", { s: lite(false), path: x.built });
      await persist();
      return render();
    }
    if (a === "remove") {
      const target = x.status[i];
      return modal(
        "Remove patch",
        "<p>Delete " +
          esc(target.dir) +
          "? ModScope deletes only the files it wrote, and refuses if any were changed. Disable the patch in your launcher first.</p>" +
          row(
            btn("Remove", "patch-remove-confirm", i, "primary"),
            btn("Cancel", "close"),
          ),
      );
    }
    if (a === "remove-confirm") {
      dlg.close();
      await job("patch-remove", { path: x.status[i].dir });
      x.built = x.built.filter((y) => y !== x.status[i].dir);
      x.status.splice(i, 1);
      await persist();
      render();
      return toast("Patch removed.");
    }
  }
  // Selects on this tab keep their own state; app.js's change handler ignores them.
  document.addEventListener("change", (e) => {
    const t = e.target;
    if (t.dataset?.patchChoice == null) return;
    const c = (st().choices[t.dataset.patchChoice] ??= {});
    if (t.value) c[t.dataset.key] = t.value;
    else delete c[t.dataset.key];
    persistSoon();
  });
  return { view, act };
})();
