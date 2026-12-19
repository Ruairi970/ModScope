"use strict";
// Backups & testing tab (Mods section). Backs up the game's own mod list file and
// switches mods off for error testing, with one-click restore. The only view that
// changes a game file: core/modlist.js backs the list up before every write and
// refuses if the file changed since it was read. Uses app.js globals at call time.
const ModLists = (() => {
  let info = null,
    loading = null;
  const st = () =>
    (d.modlist ??= { off: [], keep: [], add: [], testing: null });
  const fresh = () =>
    info && info.dir === g.dir && info.scanTime === s?.time && !info.dirty;
  // Callers awaiting a refresh that is already running get the same promise.
  function refresh() {
    return (loading ??= load().finally(() => (loading = null)));
  }
  async function load() {
    try {
      // core/modlist list() reads only s.mods; the whole scan is far larger.
      const r = await call("modlist", {
        g: { ...g, order: undefined },
        s: { mods: s?.mods || [] },
      });
      info = { ...r, dir: g.dir, scanTime: s?.time };
    } catch (e) {
      info = {
        error: e.message,
        reason: "Couldn't read the mod list: " + e.message,
        backups: [],
        dir: g.dir,
        scanTime: s?.time,
      };
    }
    if ([5, 12, 15].includes(page)) render();
  }
  // Path -> index in s.mods, built once per scan.
  let indexOf = { mods: null, map: null };
  const pathIndex = () =>
    indexOf.mods === s.mods
      ? indexOf.map
      : (indexOf = {
          mods: s.mods,
          map: new Map(s.mods.map((m, i) => [m.path, i])),
        }).map;
  // The mods a test chooses from: the list as it was before the test started, so
  // turned-off mods stay on screen and can come back.
  function universe() {
    const t = st().testing,
      at = pathIndex();
    if (t) return t.order.map((x) => at.get(x)).filter((i) => i != null);
    if (!fresh()) return [];
    return [...new Set(info.mods.filter((i) => i != null))];
  }
  // Installed mods that are not in that list. They start off and can be switched
  // on for a test.
  function extras(list) {
    const inList = new Set(list);
    return s.mods
      .map((m, i) => i)
      .filter((i) => !inList.has(i) && !s.mods[i].missing && s.mods[i].path);
  }
  // What a mod needs: from the scan, plus what it needed when the test started.
  // A rescan with the mod switched off may no longer resolve its requirements.
  function needs(i) {
    const at = pathIndex(),
      saved = st().testing?.deps?.[s.mods[i].path] || [];
    return [
      ...new Set([
        ...(s.mods[i].needs || []),
        ...saved.map((y) => at.get(y)).filter((j) => j != null),
      ]),
    ];
  }
  // Kept mods, built-in content (RimWorld Core and DLCs) and everything they need
  // stay on. A mod that needs a turned-off mod goes off with it.
  function plan() {
    const x = st(),
      list = universe(),
      extra = list.length ? extras(list) : [],
      all = [...list, ...extra],
      at = pathIndex(),
      added = new Set((x.add || []).map((y) => at.get(y))),
      keep = new Set(x.keep.map((y) => at.get(y)).filter((i) => i != null));
    for (const i of list) if (s.mods[i].builtin) keep.add(i);
    for (const i of keep) for (const j of needs(i)) keep.add(j);
    const off = new Set(
      x.off.map((y) => at.get(y)).filter((i) => i != null && !keep.has(i)),
    );
    for (const i of extra) if (!added.has(i) && !keep.has(i)) off.add(i);
    const chosen = new Set(off),
      because = new Map();
    let changed = true;
    while (changed) {
      changed = false;
      for (const i of all)
        if (!off.has(i) && !keep.has(i))
          for (const j of needs(i))
            if (off.has(j)) {
              off.add(i);
              because.set(i, j);
              changed = true;
              break;
            }
    }
    const inList = new Set(list),
      on = all.filter((i) => !off.has(i));
    return {
      all,
      list,
      extra: new Set(extra),
      keep,
      off,
      chosen,
      because,
      on,
      // Mods of the list that are off, and installed mods switched on for the test.
      offCount: list.filter((i) => off.has(i)).length,
      addCount: on.filter((i) => !inList.has(i)).length,
      candidates: list.filter((i) => !keep.has(i)),
    };
  }
  const can = () => {
    if (!s || !g) return false;
    if (!fresh()) refresh();
    return fresh() && info.writable;
  };
  function banner() {
    const t = d?.modlist?.testing;
    if (!t || page === 15) return "";
    return (
      '<p class="note">Test mod list applied: ' +
      t.offCount +
      " of " +
      t.order.length +
      " mods off since " +
      esc(date(t.time)) +
      '. <button class="link" data-a="nav" data-i="15">Restore your list</button></p>'
    );
  }
  function testing(t) {
    return panel(
      "Test list applied",
      "<p>" +
        t.offCount +
        " of " +
        t.order.length +
        " mods are off since " +
        esc(date(t.time)) +
        ". Your full list was backed up first. Start the game and check whether the error still happens.</p>" +
        row(
          btn("Restore my list", "ml-restore-test", "", "primary"),
          btn("Keep this list", "ml-end"),
        ),
    );
  }
  // Halving search: each test turns off half of the remaining suspects. The answer
  // keeps the half that holds the cause. Assumes one mod causes the error.
  function search(pl) {
    const h = st().search;
    if (!h)
      return (
        "<h3>Find the cause by halves</h3><p>ModScope turns off half of your mods and you test. Tell it whether the error still happens and it picks the next half, until one mod is left. About " +
        Math.max(1, Math.ceil(Math.log2(pl.candidates.length || 1))) +
        " tests for " +
        pl.candidates.length +
        " mods. For problems caused by two mods together, use Investigate a problem.</p>" +
        row(btn("Start halving search", "ml-search", "", "primary"))
      );
    const at = pathIndex(),
      name = (x) => s.mods[at.get(x)]?.name || x;
    if (h.found)
      return (
        "<h3>Find the cause by halves</h3><p><b>" +
        esc(name(h.found)) +
        "</b> is the likely cause: the error followed it in every test" +
        (h.steps ? " (" + h.steps + " tests)" : "") +
        ". Restore your list, then update, remove or report that mod.</p>" +
        row(btn("New search", "ml-search-stop"))
      );
    return (
      "<h3>Find the cause by halves · test " +
      (h.steps + 1) +
      "</h3><p>" +
      h.suspects.length +
      " suspects left, " +
      h.tested.length +
      " of them off now. About " +
      Math.ceil(Math.log2(h.suspects.length)) +
      " tests to go. Start the game and try to make the error happen.</p>" +
      row(
        btn("Error still happens", "ml-still", "", "primary"),
        btn("Error is gone", "ml-gone", "", "primary"),
        btn("Stop search", "ml-search-stop"),
      ) +
      det(
        "Suspects",
        "<small>" + h.suspects.map((x) => esc(name(x))).join(", ") + "</small>",
      )
    );
  }
  const det = (label, body) =>
    "<details><summary>" + esc(label) + "</summary>" + body + "</details>";
  function quick() {
    const x = st(),
      pl = plan();
    if (!pl.all.length)
      return panel(
        "Quick test",
        "<p>No enabled mods were found in the game's mod list.</p>",
      );
    const forced = [...pl.off].filter((i) => !pl.chosen.has(i));
    const item = (i) => {
      const reason = s.mods[i].builtin
        ? " · built in, always on"
        : pl.keep.has(i)
          ? " · kept on"
          : pl.because.has(i)
            ? " · off because it needs " + s.mods[pl.because.get(i)].name
            : pl.extra.has(i)
              ? " · not in your list"
              : "";
      return (
        `<label><input type="checkbox" data-ml-on="${i}" ${pl.off.has(i) ? "" : "checked"} ${pl.keep.has(i) || pl.because.has(i) ? "disabled" : ""}> ` +
        esc(s.mods[i].name) +
        "<small>" +
        esc(reason) +
        "</small></label>"
      );
    };
    return panel(
      "Quick test",
      "<p>Turn mods off to find the one causing an error, then restore your full list in one click. ModScope backs up the list before every change and only edits " +
        esc(info.format) +
        ", never mods or saves. Close the game before applying.</p>" +
        (info.note ? '<p class="note">' + esc(info.note) + "</p>" : "") +
        search(pl) +
        "<h3>Choose mods yourself</h3>" +
        row(btn("All on", "ml-allon"), btn("All off", "ml-alloff")) +
        row(
          "<b>" + pl.on.length + " on</b>",
          pl.offCount + " off",
          pl.addCount
            ? pl.addCount + " switched on from outside your list"
            : "",
          forced.length
            ? forced.length + " off because they need a mod that's off"
            : "",
          pl.keep.size ? pl.keep.size + " kept on" : "",
          pl.extra.size
            ? pl.extra.size + " installed mods not in your list"
            : "",
        ) +
        '<div class="trial-list ml-list">' +
        pl.all.map(item).join("") +
        "</div>" +
        `<details><summary>Always keep on (${x.keep.length})</summary><p>Frameworks and mods your save needs. Their requirements stay on too.</p><div class="trial-list ml-keep">` +
        pl.all
          .map(
            (i) =>
              `<label><input type="checkbox" data-ml-keep="${i}" ${x.keep.includes(s.mods[i].path) ? "checked" : ""}> ${esc(s.mods[i].name)}</label>`,
          )
          .join("") +
        "</div></details>" +
        row(
          btn("Apply to game", "ml-apply", "", "primary"),
          info.direct
            ? btn("Start without launcher", "ml-start")
            : btn("Launch via Steam", "ml-steam"),
        ),
    );
  }
  function backupsPanel() {
    const b = info.backups || [];
    const cmp = (x) =>
      x.same
        ? "Same as now"
        : x.on == null
          ? "—"
          : [x.on && x.on + " more on", x.off && x.off + " more off"]
              .filter(Boolean)
              .join(", ") || "Same mods, other changes";
    return panel(
      "Backups",
      "<p>Copies of " +
        esc(info.format || "the mod list") +
        " saved by ModScope. A backup is made automatically before every change, and restoring backs up the current list first, so you can always step back.</p>" +
        (info.file ? "<small>" + esc(info.file) + "</small>" : "") +
        (info.exists
          ? row(
              input("mlLabel", "Backup name"),
              btn("Back up now", "ml-backup", "", "primary"),
            )
          : "") +
        (b.length
          ? table(
              ["Saved", "Name", "Mods", "Compared with now", ""],
              b
                .map((x, i) =>
                  tr([
                    esc(date(x.time)),
                    esc(x.label) +
                      (x.kind === "auto"
                        ? " <small>auto</small>"
                        : x.kind === "test"
                          ? " <small>before test</small>"
                          : ""),
                    x.count ?? "—",
                    esc(cmp(x)),
                    row(
                      btn("Show", "ml-show", i, "compact"),
                      x.same ? "" : btn("Restore", "ml-restore", i, "compact"),
                      btn("Delete", "ml-delete", i, "compact"),
                    ),
                  ]),
                )
                .join(""),
            )
          : "<p>No backups yet.</p>"),
    );
  }
  function view() {
    if (!fresh()) {
      refresh();
      return panel("Backups & testing", "<p>Reading the mod list…</p>");
    }
    const t = st().testing;
    return (
      (t ? testing(t) : "") +
      (info.reason
        ? panel(
            "Quick test",
            "<p>" +
              esc(info.reason) +
              "</p>" +
              (info.error ? btn("Try again", "ml-refresh") : ""),
          )
        : quick()) +
      backupsPanel()
    );
  }
  // Write `ids` (indexes into s.mods, in load order). Returns the core result.
  async function write(ids, label, opts = {}) {
    if (!fresh()) await refresh();
    if (!info?.writable) throw Error(info?.reason || "Can't change this list.");
    // The hash of the list as last read, so a launcher change in between is caught.
    const r = await job("modlist-apply", {
      g: { ...g, order: undefined },
      s: { mods: s.mods },
      path: { ids, base: opts.base ?? info.sha, label, test: !!opts.test },
    });
    info.dirty = true;
    return r;
  }
  async function rescan() {
    // A saved Load Order checklist would hide the change from the next scan.
    await scan();
    info = null;
    render();
  }
  function keepScroll(fn) {
    const top = $(".ml-list")?.scrollTop;
    fn();
    render();
    if (top != null && $(".ml-list")) $(".ml-list").scrollTop = top;
  }
  // Write the plan and start (or continue) a test. Returns the plan written, taken
  // before the rescan, so counts and the halving search follow the real list.
  async function applyPlan(x, before) {
    if (!fresh()) await refresh();
    const p = plan(),
      path = (j) => s.mods[j].path;
    if (!p.list.length)
      throw Error("The mod list isn't loaded yet. Try again in a moment.");
    if (!p.offCount && !p.addCount && !x.testing)
      throw Error("Turn at least one mod off first.");
    const order = x.testing?.order || p.list.map(path);
    // Requirements as known now, while every mod is still enabled and resolved.
    const deps = { ...(x.testing?.deps || {}) };
    for (const i of p.all) {
      const n = (s.mods[i].needs || []).map(path);
      if (n.length)
        deps[path(i)] = [...new Set([...(deps[path(i)] || []), ...n])];
    }
    const r = await write(p.on, "Before test", { test: !x.testing });
    x.testing = {
      backup: x.testing?.backup || r.backup,
      order,
      deps,
      offCount: p.offCount,
      time: Date.now(),
      checklist: x.testing ? x.testing.checklist : g.order,
    };
    if (g.order) g.order = undefined;
    before?.(p);
    await persist();
    await rescan();
    toast(
      p.offCount +
        " mods off" +
        (p.addCount ? ", " + p.addCount + " switched on" : "") +
        ". Start the game and check the error.",
    );
    return p;
  }
  // Turn off the first half of the suspects (everything else on) and apply.
  async function next(x) {
    const h = x.search;
    h.tested = h.suspects.slice(0, Math.ceil(h.suspects.length / 2));
    x.off = [...h.tested];
    // Mods that went off because they need a tested mod count as tested too.
    await applyPlan(x, (p) => {
      const at = pathIndex();
      h.tested = h.suspects.filter((y) => p.off.has(at.get(y)));
    });
    render();
  }
  // Ending a test puts the saved Load Order checklist back and ends any search.
  function endTest(x) {
    if (x.testing?.checklist) g.order = x.testing.checklist;
    x.testing = null;
    x.search = null;
    x.off = [];
    x.add = [];
  }
  async function act(a, i) {
    const x = st();
    const pl = () => plan();
    const path = (j) => s.mods[j].path;
    switch (a) {
      case "search": {
        const suspects = pl().candidates.map(path);
        if (suspects.length < 2) throw Error("Two or more mods are needed.");
        x.search = { suspects, tested: [], steps: 0 };
        return next(x);
      }
      case "still":
      case "gone": {
        const h = x.search,
          off = new Set(h.tested);
        h.suspects = h.suspects.filter((y) => off.has(y) === (a === "gone"));
        h.steps++;
        if (h.suspects.length <= 1) {
          h.found = h.suspects[0] || null;
          if (!h.found) throw Error("No suspects left. Stop and start again.");
          await persist();
          return render();
        }
        return next(x);
      }
      case "search-stop":
        x.search = null;
        await persist();
        return render();
      case "allon":
        return keepScroll(() => {
          x.off = [];
          x.add = [];
        });
      case "alloff":
        return keepScroll(() => (x.off = pl().candidates.map(path)));
      case "apply":
        x.search = null;
        return applyPlan(x);
      case "restore-test": {
        const t = x.testing;
        await job("modlist-restore", {
          g: { ...g, order: undefined },
          s: { mods: s.mods },
          path: { id: t.backup },
        });
        endTest(x);
        await persist();
        await rescan();
        return toast("Your full mod list is back.");
      }
      case "end":
        endTest(x);
        await persist();
        return render();
      case "backup":
        await job("modlist-backup", {
          g: { ...g, order: undefined },
          s: { mods: s.mods },
          path: $("#mlLabel")?.value.trim() || "Backup",
        });
        info.dirty = true;
        render();
        return toast("Mod list backed up.");
      case "show": {
        const b = info.backups[i];
        return modal(
          b.label + " · " + date(b.time),
          pre(b.names.map((n, k) => k + 1 + ". " + n).join("\n") || "No mods"),
        );
      }
      case "restore": {
        const b = info.backups[i];
        return modal(
          "Restore " + b.label,
          "<p>Replace the game's mod list with the one saved " +
            esc(date(b.time)) +
            " (" +
            (b.count ?? "?") +
            " mods)? The current list is backed up first. Close the game before restoring.</p>" +
            row(
              btn("Restore", "ml-restore-confirm", i, "primary"),
              btn("Cancel", "close"),
            ),
        );
      }
      case "restore-confirm": {
        dlg.close();
        await job("modlist-restore", {
          g: { ...g, order: undefined },
          s: { mods: s.mods },
          path: { id: info.backups[i].id, base: info.sha },
        });
        if (x.testing) endTest(x);
        await persist();
        await rescan();
        return toast("Mod list restored.");
      }
      case "delete":
        await job("modlist-delete", {
          g: { ...g, order: undefined },
          path: info.backups[i].id,
        });
        info.dirty = true;
        return render();
      case "refresh":
        info = null;
        return render();
      case "start":
        return call("launch-direct", {
          id: g.id,
          dir: g.dir,
          wotc: s?.wotc ?? g.wotc,
        });
      case "steam":
        return call("launch", g.id);
    }
  }
  document.addEventListener("change", (e) => {
    const t = e.target,
      x = d?.modlist;
    if (!x || (t.dataset?.mlOn == null && t.dataset?.mlKeep == null)) return;
    const m = s.mods[+(t.dataset.mlOn ?? t.dataset.mlKeep)];
    // A mod outside the list is ticked on (add); one in the list is ticked off.
    const extra = t.dataset.mlOn != null && plan().extra.has(s.mods.indexOf(m));
    const key = t.dataset.mlOn == null ? "keep" : extra ? "add" : "off",
      add = key === "off" ? !t.checked : t.checked;
    keepScroll(() => {
      x[key] = (x[key] || []).filter((y) => y !== m.path);
      if (add) x[key].push(m.path);
    });
    persistSoon();
  });
  return { view, act, write, can, banner, refresh };
})();
