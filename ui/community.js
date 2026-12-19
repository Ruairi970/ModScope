"use strict";
// Community rules panel (Settings). Shared rules lists sit between ModScope's
// built-in rules and the user's local rules (core/community.js). ModScope
// downloads a list only when the user presses Download. Uses app.js globals at
// call time.
const Community = (() => {
  let info = null,
    loading = null;
  const fresh = () => info && info.game === g?.id;
  function refresh() {
    return (loading ??= load().finally(() => (loading = null)));
  }
  async function load() {
    try {
      info = { ...(await call("community-list", { g })), game: g.id };
    } catch (e) {
      info = { error: e.message, sources: [], suggested: [], game: g.id };
    }
    if (page === 11) render();
  }
  const kinds = {
    ModScope: "ModScope rules",
    RimSort: "RimSort community rules",
    LOOT: "LOOT masterlist",
  };
  function view() {
    if (!fresh()) {
      refresh();
      return panel("Community rules", "<p>Loading…</p>");
    }
    const have = new Set(info.sources.map((x) => x.url).filter(Boolean));
    const rows = info.sources.map((x, n) =>
      tr([
        esc(x.name),
        esc(kinds[x.kind] || x.kind),
        x.count.toLocaleString() +
          (x.skipped
            ? ' <small class="muted">(' +
              x.skipped.toLocaleString() +
              " skipped)</small>"
            : ""),
        esc(date(x.added)),
        (x.url ? btn("Update", "community-fetch", n, "compact") : "") +
          btn("Remove", "community-remove", n, "compact"),
      ]),
    );
    const offers = info.suggested.filter((x) => !have.has(x.url));
    return panel(
      "Community rules",
      "<p>Shared rules lists add load order, requirement and incompatibility knowledge for mods you have never written rules for. They apply after ModScope's built-in rules. Your local rules below win over both for the same pair of mods. Messages in a list show as Advice findings.</p>" +
        (info.error ? '<p class="note">' + esc(info.error) + "</p>" : "") +
        (rows.length
          ? table(["Source", "Format", "Rules", "Added", ""], rows.join(""))
          : '<p class="muted">No community rules for this game yet.</p>') +
        offers
          .map((x, n) =>
            row(
              "<span><b>" + esc(x.name) + "</b> · " + esc(x.note) + "</span>",
              btn("Download", "community-suggest", n),
            ),
          )
          .join("") +
        row(
          input("communityUrl", "https:// address of a rules file"),
          btn("Download", "community-url"),
          btn("Add from file", "community-file"),
        ) +
        '<small>Accepted formats: a ModScope rules file (JSON array or { format: "modscope-rules", rules }), RimSort communityRules.json for RimWorld, and LOOT masterlist.yaml for Skyrim SE and Fallout 4. Entries ModScope can\'t evaluate safely (LOOT conditions, regular expressions, file paths) are skipped and counted. Rescan after a change.</small>',
    );
  }
  async function act(a, i) {
    const busyWith = (p) =>
      job(p.op, { path: p.req }).then((sources) => {
        info.sources = sources;
        render();
        toast("Community rules updated. Rescan to apply them.");
      });
    if (a === "suggest") {
      const x = info.suggested.filter(
        (y) => !info.sources.some((z) => z.url === y.url),
      )[i];
      if (x)
        return busyWith({
          op: "community-fetch",
          req: { name: x.name, url: x.url },
        });
    }
    if (a === "url") {
      const url = val("communityUrl").trim();
      if (!url) throw Error("Enter the address of a rules file.");
      return busyWith({
        op: "community-fetch",
        req: { name: url.split("/").slice(-3).join("/"), url },
      });
    }
    if (a === "file") {
      const text = await call("import");
      if (!text) return;
      return busyWith({
        op: "community-add",
        req: { name: "Local file " + new Date().toLocaleDateString(), text },
      });
    }
    const x = info?.sources[i];
    if (!x) return;
    if (a === "fetch")
      return busyWith({
        op: "community-fetch",
        req: { name: x.name, url: x.url },
      });
    if (a === "remove")
      return busyWith({ op: "community-remove", req: x.name });
  }
  return { view, act, refresh };
})();
