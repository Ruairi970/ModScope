"use strict";
// Lean textures tab (Compatibility section). Experimental, Crusader Kings III only.
// Plans, and only on request builds, a separate override mod with smaller copies
// of heavy textures. Never edits mods, game files or launcher data, and never
// enables the mod. Uses app.js globals (d, s, g, state, job, render, persist, ...).
const Lean = (() => {
  const CK3 = "1158310";
  const GB = 1024 ** 3;
  const size = (n) =>
    n >= GB
      ? (n / GB).toFixed(2) + " GB"
      : n >= 1024 ** 2
        ? (n / 1024 ** 2).toFixed(1) + " MB"
        : Math.ceil((n || 0) / 1024) + " KB";
  const st = () =>
    (d.lean ??= {
      plan: null,
      cap: 2048,
      categories: {},
      mods: {},
      sort: 0,
      built: [],
      result: null,
      status: null,
    });
  const SORTS = ["Saving", "Texture memory", "Load order", "Name"];
  // Bytes saved for one mod row under the current choices.
  function saving(r, x = st()) {
    let m = x.mods[r.path] || {};
    if (m.off) return { safe: 0, assisted: 0 };
    let c = r.caps[x.cap],
      assisted = 0;
    if (m.assisted !== false)
      for (let [k, v] of Object.entries(c.cat))
        if (x.categories[k]) assisted += v.bytes;
    return { safe: c.safe.bytes, assisted };
  }
  function totals(x = st()) {
    let safe = 0,
      assisted = 0;
    for (let r of x.plan.mods) {
      let v = saving(r, x);
      safe += v.safe;
      assisted += v.assisted;
    }
    return { safe, assisted, all: safe + assisted };
  }
  const check = (attr, on, label) =>
    `<label class="check"><input type="checkbox" ${attr} ${on ? "checked" : ""} aria-label="${esc(label)}"> ${esc(label)}</label>`;
  function summaryView() {
    let x = st(),
      p = x.plan,
      t = totals();
    let stale =
      p.scanTime !== s.time
        ? '<p class="Moderate">This plan is from an older scan. Plan again.</p>'
        : "";
    let caps =
      '<label>Largest texture side <select id="lean-cap" data-lean="cap" aria-label="Cap">' +
      p.caps
        .map(
          (c) =>
            `<option value="${c}" ${c === x.cap ? "selected" : ""}>${c} px</option>`,
        )
        .join("") +
      "</select></label>";
    return panel(
      "Summary",
      `<p class="big">Lean textures could cut about <b>${esc(size(t.all))}</b> of texture memory at a ${x.cap} cap.</p>` +
        `<p>${esc(p.total.n.toLocaleString())} textures win the load order, using about ${esc(size(p.total.gpu))} of texture memory (${esc(size(p.total.files))} on disk). Safe changes: ${esc(size(t.safe))}. Assisted changes you turned on: ${esc(size(t.assisted))}.</p>` +
        '<p class="note">These are estimates of texture memory (what Direct3D allocates for each texture), not of the game\'s total memory. Only a measured launch shows the real change.</p>' +
        stale +
        row(caps) +
        "<p><b>Assisted changes</b> are off until you turn them on.</p>" +
        Object.entries(p.categories)
          .map(([k, label]) =>
            check(
              `data-lean-cat="${esc(k)}"`,
              x.categories[k],
              label + " · " + size(p.summary[x.cap].cat[k] || 0),
            ),
          )
          .join(""),
    );
  }
  function modsView() {
    let x = st(),
      rows = [...x.plan.mods];
    let key = [
      (r) => -(saving(r).safe + saving(r).assisted),
      (r) => -r.gpu,
      (r) => r.pos,
      (r) => r.name.toLowerCase(),
    ][x.sort];
    rows.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
    return panel(
      "By mod",
      row(
        '<label>Sort by <select data-lean="sort" aria-label="Sort mods">' +
          SORTS.map(
            (n, i) =>
              `<option value="${i}" ${i === x.sort ? "selected" : ""}>${n}</option>`,
          ).join("") +
          "</select></label>",
      ) +
        table(
          [
            "Mod",
            "Textures",
            "Texture memory",
            "Safe saving",
            "Assisted saving",
            "Include",
            "Assisted",
          ],
          rows
            .map((r) => {
              let m = x.mods[r.path] || {},
                v = saving(r);
              return tr([
                esc(r.name) +
                  "<br><small>" +
                  Object.entries(r.areas)
                    .sort((a, b) => b[1].gpu - a[1].gpu)
                    .slice(0, 4)
                    .map(([a, y]) => esc(a + " " + size(y.gpu)))
                    .join(" · ") +
                  "</small>",
                r.n.toLocaleString(),
                size(r.gpu),
                size(v.safe),
                size(v.assisted),
                check(
                  `data-lean-mod="${esc(r.path)}" data-k="off"`,
                  !m.off,
                  "Include " + r.name,
                ),
                check(
                  `data-lean-mod="${esc(r.path)}" data-k="assisted"`,
                  m.assisted !== false,
                  "Assisted for " + r.name,
                ),
              ]);
            })
            .join(""),
        ),
    );
  }
  function topView() {
    let p = st().plan;
    return panel(
      "Largest textures",
      table(
        ["Texture", "Mod", "Size", "Format", "Dimensions", "Mips", "At 2048"],
        p.top
          .map((t) =>
            tr([
              "<small>" + esc(t.path) + "</small>",
              esc(t.mod),
              size(t.gpu),
              esc(t.format),
              esc(t.w + "×" + t.h),
              esc(t.mips),
              `<span class="${t.tier === "Safe" ? "good" : t.tier === "Report" ? "muted" : "Moderate"}">${esc(t.tier)}</span> <small>${esc(t.reason)}</small>`,
            ]),
          )
          .join(""),
      ),
    );
  }
  function detailsView() {
    let p = st().plan;
    let reasons = Object.entries(p.reasons).sort((a, b) => b[1] - a[1]);
    let vanilla = Object.entries(p.vanilla.formats).sort();
    return panel(
      "Left alone and for information",
      `<p>${esc(p.uncompressed.n.toLocaleString())} uncompressed textures (${esc(size(p.uncompressed.bytes))}). ${esc(p.nomips.n.toLocaleString())} textures over 256 px without mips (${esc(size(p.nomips.bytes))}). ${esc(p.overridden.n.toLocaleString())} copies are overridden by a later mod and cost no texture memory (${esc(size(p.overridden.bytes))} on disk)${p.hidden ? "; " + esc(p.hidden) + " are hidden by replace_path" : ""}.</p>` +
        (reasons.length
          ? `<details><summary>Report only (${reasons.reduce((n, r) => n + r[1], 0)})</summary><ul>${reasons.map(([k, n]) => "<li>" + esc(k + ": " + n) + "</li>").join("")}</ul><ul>${p.report
              .slice(0, 100)
              .map(
                (r) =>
                  "<li><small>" +
                  esc(r.mod + " • " + r.path + " • " + r.reason) +
                  "</small></li>",
              )
              .join("")}</ul></details>`
          : "") +
        (p.duplicates.length
          ? `<details><summary>Identical textures at different paths (${p.duplicateCount}, report only)</summary><ul>${p.duplicates
              .map(
                (x) =>
                  "<li>" +
                  esc(
                    size(x.gpu) +
                      " × " +
                      x.copies.length +
                      ": " +
                      x.copies.map((c) => c.mod + " " + c.path).join(" | "),
                  ) +
                  "</li>",
              )
              .join(
                "",
              )}</ul><p class="muted">Sharing one copy would mean editing the files that point to them, which ModScope never does.</p></details>`
          : "") +
        `<details><summary>Formats the base game ships (${p.vanilla.found ? esc(p.vanilla.count) + " textures" : "game folder not found"})</summary><ul>${vanilla
          .map(
            ([k, v]) =>
              "<li>" +
              esc(
                k.replace("|", " · ") +
                  ": " +
                  Object.entries(v)
                    .map(([f, n]) => f + " " + n)
                    .join(", "),
              ) +
              "</li>",
          )
          .join("")}</ul></details>` +
        (p.notes.length
          ? `<details><summary>Notes (${p.notes.length})</summary><ul>${p.notes.map((n) => "<li>" + esc(n) + "</li>").join("")}</ul></details>`
          : ""),
    );
  }
  function view() {
    const intro =
      "<p>Most of the memory Crusader Kings III needs while it loads goes to textures. Lean textures builds a separate mod, loaded last, with smaller copies of the heaviest textures at the same paths, so the game reads those instead. Every mod keeps working; no original file is edited. Textures carry no game state, so turning the mod on or off never affects saves.</p>" +
      '<p class="note">Experimental. Planning only reads files. Nothing is written until you build, and the mod is never enabled for you.</p>';
    if (String(s.gameId || g.id) !== CK3)
      return panel(
        "Lean textures",
        intro + "<p>Lean textures is for Crusader Kings III.</p>",
      );
    if (!state.leanTextures)
      return panel(
        "Lean textures",
        intro + row(btn("Turn on Lean textures", "lean-enable", "", "primary")),
      );
    let x = st(),
      p = x.plan;
    let head = panel(
      "Lean textures",
      intro +
        row(
          btn(
            p ? "Plan again" : "Plan lean textures",
            "lean-plan",
            "",
            "primary",
          ),
          p ? btn("Export Markdown", "lean-export", 0) : "",
          p ? btn("Export JSON", "lean-export", 1) : "",
        ),
    );
    if (!p) return head;
    return head + summaryView() + modsView() + topView() + detailsView();
  }
  function markdown() {
    let x = st(),
      p = x.plan,
      t = totals();
    return (
      "# ModScope Lean textures plan\n\n" +
      `${s.game || g.name} ${p.gameVersion} · ${new Date(p.time).toISOString()} · cap ${x.cap} px\n\n` +
      `Estimated texture memory saved: ${size(t.all)} (Safe ${size(t.safe)}, Assisted ${size(t.assisted)}). ` +
      `${p.total.n} winning textures use about ${size(p.total.gpu)} of texture memory.\n\n` +
      "Estimates of texture memory, not of total game memory. Measure a launch to confirm.\n\n" +
      "| Mod | Textures | Texture memory | Safe | Assisted |\n|---|---:|---:|---:|---:|\n" +
      p.mods
        .map((r) => {
          let v = saving(r);
          return `| ${r.name.replace(/\|/g, "/")} | ${r.n} | ${size(r.gpu)} | ${size(v.safe)} | ${size(v.assisted)} |`;
        })
        .join("\n") +
      "\n\n## Largest textures\n\n| Texture | Mod | Size | Format | Dimensions | Mips |\n|---|---|---:|---|---|---:|\n" +
      p.top
        .map(
          (t) =>
            `| ${t.path} | ${t.mod.replace(/\|/g, "/")} | ${size(t.gpu)} | ${t.format} | ${t.w}×${t.h} | ${t.mips} |`,
        )
        .join("\n") +
      "\n"
    );
  }
  async function act(a, i) {
    const x = st();
    if (a === "enable") {
      state.leanTextures = true;
      await storage("settings", state);
      return render();
    }
    if (a === "plan") {
      x.plan = await job("textures-plan", { s: lite() });
      await persist();
      render();
      return toast(
        x.plan.total.n.toLocaleString() +
          (x.plan.total.n === 1 ? " texture" : " textures") +
          " planned. No files were changed.",
      );
    }
    if (a === "export" && x.plan)
      return output(
        i == 1
          ? JSON.stringify({ settings: settings(), plan: x.plan }, null, 2)
          : markdown(),
        i == 1 ? "json" : "md",
      );
  }
  // The scan fields the worker needs; keeps the message small.
  const lite = () => ({
    mods: s.mods,
    gameId: s.gameId || g.id,
    vanilla: s.vanilla,
    dir: s.dir,
    userDir: s.userDir,
    version: s.version,
    time: s.time,
  });
  const settings = (x = st()) => ({
    cap: x.cap,
    categories: x.categories,
    mods: x.mods,
  });
  // Inputs on this tab keep their own state; app.js's change handler ignores them.
  document.addEventListener("change", (e) => {
    const t = e.target,
      x = d?.lean;
    if (!x) return;
    if (t.dataset?.lean === "cap") x.cap = Number(t.value);
    else if (t.dataset?.lean === "sort") x.sort = Number(t.value);
    else if (t.dataset?.leanCat) x.categories[t.dataset.leanCat] = t.checked;
    else if (t.dataset?.leanMod) {
      let m = (x.mods[t.dataset.leanMod] ??= {});
      if (t.dataset.k === "off") m.off = !t.checked;
      else m.assisted = t.checked;
    } else return;
    persist();
    // Keep the reader's place: a checkbox deep in the mod table must not jump.
    const top = main.scrollTop,
      inner = [...document.querySelectorAll(".scroll")].map((x) => x.scrollTop);
    render();
    main.scrollTop = top;
    document
      .querySelectorAll(".scroll")
      .forEach((x, i) => (x.scrollTop = inner[i] || 0));
  });
  return { view, act, markdown, lite, settings, size, st };
})();
