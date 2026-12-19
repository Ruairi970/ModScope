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
  const count = (n, word) =>
    Number(n || 0).toLocaleString() + " " + word + (n === 1 ? "" : "s");
  const SORTS = ["Saving", "Texture memory", "Load order", "Name"];
  // Compression and added mips count only once texconv is ready.
  const on = (k, x = st()) =>
    !!x.categories[k] &&
    (!["compress", "mips"].includes(k) || !!x.texconv?.ready);
  // Bytes saved for one mod row under the current choices.
  function saving(r, x = st()) {
    let m = x.mods[r.path] || {};
    if (m.off) return { safe: 0, assisted: 0 };
    let c = r.caps[x.cap],
      assisted = 0;
    if (m.assisted !== false)
      for (let [k, v] of Object.entries(c.cat))
        if (on(k, x)) assisted += v.bytes;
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
        `<p>${esc(count(p.total.n, "texture"))} ${p.total.n === 1 ? "wins" : "win"} the load order, using about ${esc(size(p.total.gpu))} of texture memory (${esc(size(p.total.files))} on disk). Safe changes: ${esc(size(t.safe))}. Assisted changes you turned on: ${esc(size(t.assisted))}.</p>` +
        '<p class="note">These are estimates of texture memory (what Direct3D allocates for each texture), not of the game\'s total memory. Only a measured launch shows the real change.</p>' +
        stale +
        row(caps) +
        "<p><b>Assisted changes</b> are off until you turn them on.</p>" +
        Object.entries(p.categories)
          .map(([k, label]) =>
            check(
              `data-lean-cat="${esc(k)}"` +
                ((k === "compress" || k === "mips") && !x.texconv?.ready
                  ? " disabled"
                  : ""),
              x.categories[k],
              label + " · " + size(p.summary[x.cap].cat[k] || 0),
            ),
          )
          .join(""),
    );
  }
  function texconvView() {
    let c = st().texconv;
    if (!c) return "";
    let body = !c.supported
      ? "<p>Compression and added mips use Microsoft's texconv, which runs on Windows only. Mip stripping works everywhere.</p>"
      : c.ready
        ? `<p class="good">texconv is ready (${esc(c.texconv.version)}, ${esc(c.texconv.path)}).</p>`
        : `<p>${esc(c.texconv?.problem || "Compressing uncompressed textures and adding missing mips use Microsoft's texconv (DirectXTex, MIT licence). ModScope downloads the pinned " + c.pinned.version + " release from GitHub only when you click, and checks its SHA-256.")}</p>` +
          row(
            btn("Download texconv", "lean-texconv-licence"),
            btn("Use my own texconv.exe", "lean-texconv-own"),
          );
    return panel("Compression and missing mips", body);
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
  const parentOf = (dir) => dir.replace(/[\\/][^\\/]+[\\/]?$/, "");
  const steps = (r) =>
    "<ol><li>In Irony Mod Manager, add <b>ModScope Lean Textures</b> at the very bottom of your collection" +
    (r.launcher
      ? " (ModScope added " + esc(r.launcher) + " so it is listed)"
      : " (if Irony does not list it, press Check lean mods, then Add to launcher list)") +
    ".</li><li>Apply the collection, then start the game.</li><li>To undo, disable the mod or remove it here. Textures carry no game state, so turning it on or off never affects saves.</li></ol>";
  function resultView() {
    const r = st().result;
    if (!r) return "";
    return panel(
      "Lean mod built",
      `<p>${esc(count(r.files, "smaller texture"))} in ${esc(r.dir)} (${esc(size(r.bytes))} on disk, ${esc(r.reused.toLocaleString())} reused from the last build). Estimated texture memory saved: <b>${esc(size(r.saved))}</b>.</p>` +
        (r.launcherError
          ? '<p class="High">The launcher file was not written: ' +
            esc(r.launcherError) +
            "</p>"
          : "") +
        steps(r) +
        (r.failedCount
          ? `<details><summary>${esc(r.failedCount)} textures left out (they failed a check and were not written)</summary><ul>${r.failed.map((x) => "<li><small>" + esc(x) + "</small></li>").join("")}</ul></details>`
          : "") +
        (r.notes?.length
          ? `<details><summary>Skipped (${r.notes.length})</summary><ul>${r.notes.map((x) => "<li><small>" + esc(x) + "</small></li>").join("")}</ul></details>`
          : ""),
    );
  }
  function statusView() {
    const list = st().status;
    if (!list) return "";
    if (!list.length)
      return panel(
        "Lean mods",
        "<p>No lean mod found. Build one, or add the folder's parent as a mod folder and scan.</p>",
      );
    return panel(
      "Lean mods",
      list
        .map(
          (x, i) =>
            row(
              `<span class="${x.state === "Current" ? "good" : "High"}">${esc(x.state)}</span>`,
              '<span class="grow">' + esc(x.dir) + "</span>",
              x.state === "Unreadable" ? "" : btn("Rebuild", "lean-rebuild", i),
              x.state === "Unreadable" || x.launcher
                ? ""
                : btn("Add to launcher list", "lean-register", i),
              x.state === "Unreadable" ? "" : btn("Remove", "lean-remove", i),
            ) +
            (x.files != null
              ? `<p>${esc(x.files.toLocaleString())} textures, cap ${esc(x.settings?.cap)} px, built ${esc(date(x.created))} for ${esc(x.gameVersion || "unknown version")}. Estimated saving ${esc(size(x.saved))}. ${x.installed ? (x.enabled ? "Enabled in the scanned load order." : "Installed, not enabled.") : "Not in the scanned mod list."}</p>`
              : "") +
            (x.reasons?.length
              ? "<details" +
                (x.reasons.length < 6 ? " open" : "") +
                "><summary>Why (" +
                x.reasons.length +
                ")</summary><ul>" +
                x.reasons
                  .map((r) => "<li><small>" + esc(r) + "</small></li>")
                  .join("") +
                "</ul></details>"
              : ""),
        )
        .join("") +
        (list.some((x) => x.state === "Stale")
          ? "<p>A source texture or the load order changed. Rebuild before playing; until then the game may show an older copy of a changed texture.</p>"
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
          p ? btn("Build lean mod", "lean-build") : "",
          btn("Check lean mods", "lean-status"),
          p ? btn("Export Markdown", "lean-export", 0) : "",
          p ? btn("Export JSON", "lean-export", 1) : "",
        ),
    );
    if (!p) return head + resultView() + statusView();
    return (
      head +
      resultView() +
      statusView() +
      summaryView() +
      modsView() +
      topView() +
      detailsView()
    );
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
      x.texconv = await job("textures-texconv");
      await persist();
      render();
      return toast(
        x.plan.total.n.toLocaleString() +
          (x.plan.total.n === 1 ? " texture" : " textures") +
          " planned. No files were changed.",
      );
    }
    if (a === "build") {
      let t = totals();
      if (!t.all) throw Error("Nothing is selected at this cap.");
      return modal(
        "Build lean mod",
        `<p>ModScope writes a new folder named ModScope-Lean-Textures, with about ${esc(size(t.all))} less texture memory, into a folder you choose next. Pick a fast local drive (an NVMe drive if you have one), outside your mods, game and launcher folders. Your mods are only read.</p>` +
          check(
            'id="lean-register"',
            false,
            "Also add ModScope-Lean-Textures.mod to " +
              ((s.userDir?.path || "your Crusader Kings III folder") + "/mod") +
              " so Irony and the launcher list it",
          ) +
          '<p class="muted">The mod is never enabled for you. You add it at the bottom of your Irony collection yourself.</p>' +
          row(
            btn("Choose folder and build", "lean-build-go", "", "primary"),
            btn("Cancel", "close"),
          ),
      );
    }
    if (a === "build-go" || a === "rebuild") {
      let register = a === "build-go" && !!$("#lean-register")?.checked,
        target = a === "rebuild" ? x.status[i] : null;
      dlg.close();
      let parent = target ? parentOf(target.dir) : await pick();
      if (!parent) return;
      let req = target
        ? { parent, settings: target.settings, rebuild: true }
        : {
            parent,
            settings: settings(),
            orderHash: x.plan.orderHash,
            register,
          };
      try {
        x.result = await job("textures-build", { s: lite(), path: req });
      } catch (e) {
        // A cancelled build leaves a marked staging folder; remove it now.
        if (/stopped/i.test(e.message))
          await job("textures-cleanup", { path: parent }).catch(() => {});
        throw e;
      }
      x.built = [...new Set([x.result.dir, ...x.built])].slice(0, 10);
      x.status = null;
      await persist();
      render();
      return toast(
        "Lean mod built and verified: " +
          count(x.result.files, "texture") +
          ".",
      );
    }
    if (a === "status") {
      x.status = await job("textures-status", { s: lite(), path: x.built });
      await persist();
      return render();
    }
    if (a === "register") {
      let r = await job("textures-register", {
        s: lite(),
        path: x.status[i].dir,
      });
      x.status[i].launcher = r.file;
      await persist();
      render();
      return toast(
        "Added " +
          r.file +
          ". Add the mod at the bottom of your Irony collection.",
      );
    }
    if (a === "remove")
      return modal(
        "Remove lean mod",
        "<p>Delete " +
          esc(x.status[i].dir) +
          "? ModScope deletes only the files it wrote whose contents are unchanged, plus its launcher file. Anything else stays and is listed. Disable the mod in Irony first.</p>" +
          row(
            btn("Remove", "lean-remove-confirm", i, "primary"),
            btn("Cancel", "close"),
          ),
      );
    if (a === "remove-confirm") {
      dlg.close();
      let dir = x.status[i].dir,
        r = await job("textures-remove", { path: dir });
      if (!r.kept.length) x.built = x.built.filter((y) => y !== dir);
      x.status = null;
      if (x.result?.dir === dir) x.result = null;
      await persist();
      render();
      return r.kept.length
        ? modal(
            "Partly removed",
            "<p>" +
              esc(r.removed) +
              " files removed. These were left in place:</p><ul>" +
              r.kept
                .slice(0, 50)
                .map((k) => "<li>" + esc(k) + "</li>")
                .join("") +
              "</ul>",
          )
        : toast("Lean mod removed.");
    }
    if (a === "texconv-licence")
      return modal(
        "Download texconv",
        `<p>ModScope will download texconv.exe ${esc(x.texconv.pinned.version)} from ${esc(x.texconv.pinned.url)}, check that its SHA-256 is ${esc(x.texconv.pinned.sha256)}, and keep it in ModScope's data folder. texconv is Microsoft's DirectXTex tool, under this licence:</p>` +
          pre(x.texconv.licence) +
          row(
            btn("Accept and download", "lean-texconv-get", "", "primary"),
            btn("Cancel", "close"),
          ),
      );
    if (a === "texconv-get" || a === "texconv-own") {
      dlg.close();
      let path = a === "texconv-own" ? await file() : null;
      if (a === "texconv-own" && !path) return;
      await job(
        a === "texconv-get" ? "textures-texconv-get" : "textures-texconv-use",
        { path },
      );
      x.texconv = await job("textures-texconv");
      await persist();
      render();
      return toast("texconv is ready.");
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
    categories: Object.fromEntries(
      Object.keys(x.categories)
        .filter((k) => on(k, x))
        .map((k) => [k, true]),
    ),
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
