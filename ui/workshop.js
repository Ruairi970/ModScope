"use strict";
// Optional Steam Workshop check (Mods → Installed). Asks before it sends the
// list's Workshop IDs to Steam's public Web API (core/workshop.js). Uses app.js
// globals at call time.
const Workshop = (() => {
  const ids = () => s.mods.filter((m) => m.workshop && !m.missing);
  function button() {
    return ids().length ? btn("Check Workshop online", "workshop-ask") : "";
  }
  function show() {
    const r = d.workshop;
    if (!r) return;
    modal(
      "Steam Workshop check",
      "<p>" +
        esc(date(r.time)) +
        " · " +
        r.checked.toLocaleString() +
        " Workshop mods checked. Only mods that need attention are listed: removed or banned items first, then updates Steam has not downloaded, then recent updates (a common cause of new problems).</p>" +
        (r.rows.length
          ? table(
              ["Mod", "State", "Workshop updated", "In list"],
              r.rows
                .map((x) =>
                  tr([
                    esc(x.name) +
                      (x.title && x.title !== x.name
                        ? "<br><small>" + esc(x.title) + "</small>"
                        : ""),
                    esc(x.state),
                    esc(x.updated ? date(x.updated * 1000) : "—"),
                    x.enabled == null ? "Unknown" : x.enabled ? "On" : "Off",
                  ]),
                )
                .join(""),
            )
          : "<p>Every Workshop mod is available and up to date.</p>") +
        row(
          btn("Check again", "workshop-go"),
          btn("Export JSON", "workshop-export"),
        ),
    );
  }
  async function act(a) {
    if (a === "export") return output(JSON.stringify(d.workshop, null, 2));
    if (a === "ask" && d.workshop && state.workshopOk) return show();
    if (a === "ask" && !state.workshopOk)
      return modal(
        "Check the Workshop online?",
        "<p>ModScope will send the Workshop IDs of your " +
          ids().length.toLocaleString() +
          " Workshop mods to Steam's public Web API (api.steampowered.com) and read back each item's title, last update and whether it is still available. Nothing else is sent, and nothing is changed.</p>" +
          row(btn("Check now", "workshop-go"), btn("Cancel", "close")),
      );
    if (a !== "go" && a !== "ask") return;
    state.workshopOk = true;
    if (dlg.open) dlg.close();
    const mods = s.mods.map((m) => ({
      name: m.name,
      workshop: m.missing ? "" : m.workshop || "",
      updated: m.updated || null,
      enabled: m.enabled,
    }));
    const r = await job("workshop", { path: { mods } });
    d.workshop = { time: Date.now(), ...r };
    await persist();
    show();
  }
  return { button, act };
})();
