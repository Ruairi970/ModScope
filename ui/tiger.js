"use strict";
// Whole mod list check with the user's own ck3-tiger (Compatibility → Findings,
// CK3 only). ModScope never downloads ck3-tiger; the executable chosen here is
// the same one Patch Builder uses. Uses app.js globals at call time.
const Tiger = (() => {
  const exe = () => d?.patch?.tiger;
  const SEV = ["fatal", "error", "warning", "untidy", "tips"];
  function button() {
    if (String(s?.gameId || g?.id) !== "1158310") return "";
    return btn(
      d?.tigerCheck ? "ck3-tiger results" : "Check with ck3-tiger",
      d?.tigerCheck ? "tiger-show" : "tiger-run",
    );
  }
  function show() {
    const r = d.tigerCheck;
    if (!r) return;
    const counts = (c) =>
      SEV.filter((x) => c[x])
        .map((x) => c[x].toLocaleString() + " " + x)
        .join(", ");
    const top = (k) =>
      Object.entries(k)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([key, n]) => key + " ×" + n)
        .join(", ");
    modal(
      "ck3-tiger on the whole mod list",
      "<p>" +
        esc(date(r.time)) +
        " · " +
        r.checked.toLocaleString() +
        " mods checked · " +
        r.total.toLocaleString() +
        " reports" +
        (r.outside
          ? " (" + r.outside.toLocaleString() + " outside any mod folder)"
          : "") +
        ". Mods with the most serious reports are first. A report is credited to the mod whose file it points at; a conflict between two mods is listed under the one ck3-tiger names first. Many warnings are harmless; fatal and error reports are the ones worth checking first.</p>" +
        (r.mods.length
          ? table(
              ["Mod", "Reports", "Most common"],
              r.mods
                .slice(0, 300)
                .map((m) =>
                  tr([
                    esc(m.name),
                    esc(counts(m.counts)),
                    "<small>" + esc(top(m.keys)) + "</small>",
                  ]),
                )
                .join(""),
            )
          : "<p>No reports in any mod's files.</p>") +
        row(
          btn("Export JSON", "tiger-export"),
          btn("Run again", "tiger-run"),
          btn("Change ck3-tiger", "tiger-pick"),
        ),
    );
  }
  async function act(a) {
    if (a === "show") return show();
    if (a === "export") return output(JSON.stringify(d.tigerCheck, null, 2));
    if (a === "pick" || (a === "run" && !exe())) {
      const path = await file();
      if (!path) return;
      (d.patch ??= {
        plan: null,
        selected: [],
        choices: {},
        built: [],
        result: null,
        status: null,
      }).tiger = path;
      await persist();
      if (a === "pick") return render();
    }
    if (a !== "run" && a !== "pick") return;
    const mods = s.mods
      .filter((m) => m.enabled === true && m.pos && !m.missing && m.path)
      .sort((x, y) => x.pos - y.pos)
      .map((m) => ({ name: m.name, path: m.path }));
    if (!mods.length)
      throw Error("No enabled mods with a known load order. Scan first.");
    toast(
      "Running ck3-tiger on " + mods.length + " mods. This can take minutes.",
    );
    const r = await job("tiger-playset", { path: { exe: exe(), mods } });
    if (!r.ok) throw Error(r.problem);
    d.tigerCheck = {
      time: Date.now(),
      checked: r.checked,
      total: r.total,
      outside: r.outside,
      mods: r.mods.map(({ name, counts, keys, reports }) => ({
        name,
        counts,
        keys,
        reports: reports.slice(0, 50),
      })),
    };
    await persist();
    render();
    show();
  }
  return { button, act };
})();
