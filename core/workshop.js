// Optional Steam Workshop lookup. Runs only when the user asks, because it sends
// the list's Workshop IDs to Steam. Uses the public Steam Web API method
// ISteamRemoteStorage/GetPublishedFileDetails, which needs no API key
// (partner.steamgames.com/doc/webapi/ISteamRemoteStorage).
const URL =
  "https://api.steampowered.com/ISteamRemoteStorage/GetPublishedFileDetails/v1/";
const BATCH = 100;

// ids -> { id: { found, title, updated, size, banned, app } }. `updated` is in
// seconds, like the Steam client's own appworkshop .acf files.
async function lookup(ids, fetcher = fetch) {
  ids = [...new Set(ids.map(String).filter((x) => /^\d{1,20}$/.test(x)))];
  const out = {};
  for (let n = 0; n < ids.length; n += BATCH) {
    const part = ids.slice(n, n + BATCH),
      body = new URLSearchParams({ itemcount: String(part.length) });
    part.forEach((id, i) => body.set("publishedfileids[" + i + "]", id));
    const res = await fetcher(URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });
    if (!res.ok) throw Error("Steam answered HTTP " + res.status);
    const list = (await res.json())?.response?.publishedfiledetails || [];
    for (const x of list) {
      const id = String(x.publishedfileid);
      out[id] =
        x.result === 1
          ? {
              found: true,
              title: String(x.title || ""),
              updated: +x.time_updated || null,
              size: +x.file_size || null,
              banned: !!x.banned,
              app: String(x.consumer_app_id || ""),
            }
          : { found: false };
    }
  }
  return out;
}

// What the lookup says about each installed Workshop mod. Removed or banned
// items are worth knowing first; an update Steam has not downloaded yet means
// the local copy is older than the published one.
function review(mods, info, game, now = Date.now()) {
  const rows = [];
  mods.forEach((m, i) => {
    const x = m.workshop && info[m.workshop];
    if (!x) return;
    let state, level;
    if (!x.found) {
      state = "Not available on the Workshop (removed, hidden or private)";
      level = 0;
    } else if (x.banned) {
      state = "Banned on the Workshop";
      level = 0;
    } else if (x.app && game && x.app !== String(game)) {
      state = "Published for another game (" + x.app + ")";
      level = 1;
    } else if (m.updated && x.updated > m.updated) {
      state = "Newer version published; Steam has not downloaded it yet";
      level = 1;
    } else if (x.updated && now / 1000 - x.updated < 7 * 86400) {
      state = "Updated in the last 7 days";
      level = 2;
    } else return;
    rows.push({
      i,
      name: m.name,
      workshop: m.workshop,
      title: x.title || "",
      updated: x.updated || null,
      enabled: m.enabled,
      state,
      level,
    });
  });
  return rows.sort(
    (a, b) => a.level - b.level || (b.updated || 0) - (a.updated || 0),
  );
}

module.exports = { lookup, review, URL };
