"use strict";
const $ = (s) => document.querySelector(s),
  // Large results cross IPC as one JSON string ({ __json }), which Electron moves
  // about twice as fast as the same object graph.
  call = async (op, arg) => {
    const r = await api.call(op, arg);
    return r && typeof r.__json === "string" ? JSON.parse(r.__json) : r;
  },
  pick = () => call("pick", true),
  file = () => call("pick", false);
const pages = [
  "Dashboard",
  "Game Library",
  "Mod Manager",
  "Compatibility",
  "Load Order",
  "Stability Lab",
  "Crash Diagnostics",
  "Save Analysis",
  "Profiles",
  "History",
  "Reports",
  "Settings",
  "Investigations",
  "Optimise",
  "Patch Builder",
  "Backups & testing",
  "Lean textures",
  "Launch speed",
];
const paths = [
  "M3 3h7v8H3zM14 3h7v5h-7zM3 15h7v6H3zM14 12h7v9h-7z",
  "M4 4v16M9 4v16M14 4l6 16",
  "M3 6l9-4 9 4-9 5zM3 12l9 5 9-5M3 17l9 5 9-5",
  "M12 2l8 4v6q0 6-8 10-8-4-8-10V6zM8 12l3 3 5-6",
  "M4 5h10M4 12h8M4 19h6M18 5v14l-4-4m4 4 4-4",
  "M8 3h8M10 3v7L3 21h18l-7-11V3M8 15h8",
  "M2 13h5l3-9 4 16 3-7h5",
  "M4 3h13l4 4v14H4zM8 3v6h8V3M8 20v-7h9v7",
  "M3 5h7l3 3h8v12H3z",
  "M3 11a9 9 0 1 1 3 8M3 5v6h6M12 7v6l4 2",
  "M5 2h10l5 5v15H5zM9 11h7M9 16h7",
  "M3 6h5m4 0h9M3 17h10m4 0h4M8 4h4v4H8zM13 15h4v4h-4z",
];
paths.push("M10 3a7 7 0 1 0 0 14a7 7 0 1 0 0 -14M15 15l6 6");
// Sidebar sections. Each groups one or more views (indexes into `pages`); a section
// with several views shows them as tabs. The first view is the section's default.
const groups = [
  ["Dashboard", 0, [0, "Overview"], [12, "Investigation"]],
  ["Mods", 2, [2, "Installed"], [4, "Load Order"], [15, "Backups & testing"]],
  [
    "Compatibility",
    3,
    [3, "Findings"],
    [13, "Optimise"],
    [17, "Launch speed"],
    [14, "Patch Builder"],
    [16, "Lean textures"],
  ],
  ["Stability Lab", 5, [5]],
  ["Diagnose", 6, [6, "Crashes"], [7, "Saves"], [10, "Reports"]],
  ["Snapshots", 9, [8, "Profiles"], [9, "History"]],
  ["Settings", 11, [11, "Settings"], [1, "Game Library"]],
];
const groupOf = (i) => groups.find((x) => x.slice(2).some((v) => v[0] === i));
function tabs() {
  // Lean textures (16) is for Crusader Kings III only.
  const views = groupOf(page)
    .slice(2)
    .filter(
      ([i]) =>
        i !== 16 || String(s?.gameId || g?.id) === "1158310" || page === 16,
    );
  return views.length > 1
    ? '<div class="tabs" role="tablist">' +
        views
          .map(
            ([i, name]) =>
              `<button role="tab" aria-selected="${i === page}" class="${i === page ? "active" : ""}" data-a="nav" data-i="${i}">${esc(name)}</button>`,
          )
          .join("") +
        "</div>"
    : "";
}
const esc = (x) =>
  String(x ?? "—")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
const btn = (name, a, i = "", cls = "") =>
  `<button class="${cls}" data-a="${a}" data-i="${i}">${esc(name)}</button>`;
const select = (id, opts, val) =>
  `<select aria-label="${id}" id="${id}">${opts.map((x, i) => `<option value="${i}" ${i == val ? "selected" : ""}>${esc(x)}</option>`).join("")}</select>`;
const panel = (title, body) =>
  `<div class="panel"><h2>${esc(title)}</h2>${body}</div>`;
const row = (...a) =>
    `<div class="row">${a
      .filter((x) => x != null && x !== "")
      .map((x) => (String(x).startsWith("<") ? x : "<span>" + x + "</span>"))
      .join("")}</div>`,
  // tabindex: a long block can be scrolled from the keyboard.
  pre = (x) =>
    `<pre tabindex="0">${esc(typeof x === "string" ? x : JSON.stringify(x, null, 2))}</pre>`,
  list = (a) =>
    "<ul>" + a.map((x) => "<li>" + esc(x) + "</li>").join("") + "</ul>";
const date = (t) => (t ? new Date(t).toLocaleString() : "Unknown"),
  join = (a) => a.map(esc).join(", ") || "—",
  dt = (m) => date(m.updated * 1000 || m.modified);
const input = (id, label, v = "") =>
  `<input id="${id}" placeholder="${label}" aria-label="${label}" value="${esc(v)}">`;
// A header that is already a <th> (for aria-sort) is used as it is.
const table = (headers, body) =>
  `<div class="scroll"><table><thead><tr>${headers.map((x) => (String(x).startsWith("<th") ? x : "<th>" + x + "</th>")).join("")}</tr></thead><tbody>${body}</tbody></table></div>`;
const tr = (cells, attr = "") =>
  `<tr ${attr}>${cells.map((x) => "<td>" + x + "</td>").join("")}</tr>`;
const dlg = $("dialog"),
  main = $("section"),
  foot = $("footer");
function modal(title, body) {
  dlg.innerHTML =
    row('<h2 class="grow">' + esc(title) + "</h2>", btn("Close", "close")) +
    body;
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0;
}
let timer,
  busy = false,
  lastError = "";
// Plain notices fade after 6 s. Errors are sticky: they stay until dismissed and can be
// copied, because a failed scan or import must never vanish unread.
function toast(t, o = {}) {
  clearTimeout(timer);
  foot.hidden = false;
  foot.className = o.sticky ? "sticky" : "";
  foot.innerHTML =
    `<span>${esc(t)}</span>` +
    (o.html || "") +
    (busy ? btn("Cancel", "cancel") : "") +
    (o.sticky ? btn("Copy details", "copy") + btn("Dismiss", "dismiss") : "") +
    (o.below || "");
  if (!busy && !o.sticky) timer = setTimeout(() => (foot.hidden = true), 6000);
}
async function copyDetails() {
  let b = foot.querySelector('[data-a="copy"]'),
    done = (ok) => b && (b.textContent = ok ? "Copied" : "Copy failed");
  try {
    await navigator.clipboard.writeText(lastError);
    return done(true);
  } catch {}
  let t = document.createElement("textarea");
  t.value = lastError;
  document.body.append(t);
  t.select();
  try {
    done(document.execCommand("copy"));
  } catch {
    done(false);
  }
  t.remove();
}
// "about 40 s left", "about 3 min left". Rounded so the figure does not
// jitter. Same wording as core/estimate.js left().
function timeLeft(ms) {
  if (ms == null) return "estimating time left";
  const sec = ms / 1000;
  if (sec < 3) return "almost done";
  if (sec < 10) return "a few seconds left";
  if (sec < 60) return "about " + Math.round(sec / 5) * 5 + " s left";
  if (sec < 3600) return "about " + Math.round(sec / 60) + " min left";
  return "about " + (sec / 3600).toFixed(1) + " h left";
}
// Jobs report { name, count } and, where the total is known, total, percent
// and eta (ms, null while estimating). The bar and time left are redrawn in
// place so the Cancel button stays put; the text changes at most twice a
// second so screen readers are not flooded.
let progressShown = 0,
  scanEnd = null;
// Time after the scan itself: sending results to the window, saving and
// drawing them. Learned per file from the last scan on this PC.
const handoffPerFile = () =>
  Math.min(5, Number(localStorage.getItem("handoffPerFile")) || 0.08);
api.progress((x) => {
  if (!busy) return;
  if (x.phase === "files" || x.phase === "analysis") {
    scanEnd = x.eta == null ? null : Date.now() + x.eta;
    if (x.eta != null) x = { ...x, eta: x.eta + handoffPerFile() * x.total };
  }
  const parts = [x.name],
    count = x.count?.toLocaleString();
  if (x.phase === "analysis") parts.push("all files read");
  else if (x.total && x.phase === "files")
    parts.push(count + " of " + x.total.toLocaleString() + " files");
  else if (count != null)
    parts.push(count + (x.phase || x.elapsed != null ? " files" : ""));
  if ("eta" in x) parts.push(timeLeft(x.eta));
  else if (x.elapsed != null) parts.push((x.elapsed / 1000).toFixed(1) + " s");
  const text = parts.join(" · "),
    bar = foot.querySelector("progress");
  if (x.percent != null && bar && !foot.hidden) {
    bar.value = x.percent;
    if (Date.now() - progressShown < 500) return;
    progressShown = Date.now();
    foot.querySelector("span").textContent = text;
    return;
  }
  progressShown = Date.now();
  toast(text, {
    below:
      x.percent != null
        ? `<progress max="100" value="${Number(x.percent) || 0}" aria-label="Progress"></progress>`
        : "",
  });
});
let db,
  state = { games: [], roots: [], selected: 0 },
  g,
  s,
  d,
  page = 0,
  offset = 0,
  q = "",
  filter = 0,
  sort = 2,
  reverse = false,
  selected = new Set(),
  detected = [],
  watcher,
  fmt = 0,
  session = 0,
  setupPick = null;
const known = () => d.profiles.find((x) => x.working),
  current = () => d.profiles.find((x) => x.id === d.active),
  diag = () => d.sessions[session];
function storage(key, value) {
  return new Promise((resolve, reject) => {
    let tx = db.transaction("data", value ? "readwrite" : "readonly"),
      o = tx.objectStore("data"),
      r = value ? o.put(value, key) : o.get(key);
    tx.oncomplete = () => resolve(r.result);
    tx.onabort = () => reject(tx.error);
  });
}
// Each game's record is stored in parts, so a small change never rewrites the scan:
//   scan:<dir>      the last scan, written once per scan
//   history:<dir>   scan snapshots
//   cases:<dir>     investigations
//   sessions:<dir>  log analyses
//   ui:<dir>        everything else: reviews, ignored, profiles, tab state
// `d` stays one object in memory. The old single record under <dir> is migrated once.
const PARTS = ["scan", "history", "cases", "sessions"];
function uiPart(x) {
  const out = { ...x };
  for (const k of PARTS) delete out[k];
  return out;
}
function readKeys(keys, count = false) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction("data", "readonly"),
      o = tx.objectStore("data"),
      r = keys.map((k) => (count ? o.count(k) : o.get(k)));
    tx.oncomplete = () => resolve(r.map((x) => x.result));
    tx.onabort = () => reject(tx.error);
  });
}
function writeParts(dir, rec, parts, drop = []) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction("data", "readwrite"),
      o = tx.objectStore("data");
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error || Error("State write interrupted"));
    try {
      o.put(state, "settings");
      if (dir && rec)
        for (const p of parts) {
          const v = p === "ui" ? uiPart(rec) : rec[p];
          if (v === undefined) o.delete(p + ":" + dir);
          else o.put(v, p + ":" + dir);
        }
      for (const k of drop) o.delete(k);
    } catch (error) {
      tx.abort();
      reject(error);
    }
  });
}
let pending = new Set(),
  saveTimer = null;
// Save the settings and the named parts of this game's record ("ui" and "cases"
// when none are named). Interrupted writes roll back together.
async function persist(...parts) {
  if (!parts.length) parts = ["ui", "cases"];
  parts = [...new Set([...parts, ...pending])];
  pending.clear();
  clearTimeout(saveTimer);
  saveTimer = null;
  await writeParts(g?.dir, d, parts);
}
// For change handlers (checkboxes, selects): one save about 300 ms after the
// last change, instead of one per click.
function persistSoon(...parts) {
  for (const p of parts.length ? parts : ["ui", "cases"]) pending.add(p);
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => persist().catch(error), 300);
}
addEventListener("pagehide", () => pending.size && persist().catch(() => {}));
// Investigations keep these few fields of each finding per scan, not whole findings.
const slimFindings = (list) =>
  (list || []).map(({ key, id, title, severity, ids }) => ({
    key,
    id,
    title,
    severity,
    ids,
  }));
function slimCase(c) {
  for (const x of c.scans || [])
    if (x.findings?.some((f) => f.details || f.action))
      x.findings = slimFindings(x.findings);
  // The first scan and the last five.
  if (c.scans?.length > 6) c.scans.splice(1, c.scans.length - 6);
  return c;
}
// Closed investigations beyond the newest 20 are dropped.
function pruneCases(list) {
  let closed = 0;
  return (list || []).filter((c) => !c.closed || ++closed <= 20);
}
// This game's record without its scan, migrating the old single record.
async function record(dir) {
  const [ui, history, cases, sessions] = await readKeys(
    ["ui", "history", "cases", "sessions"].map((p) => p + ":" + dir),
  );
  if (ui)
    return { ...ui, history: history || [], cases, sessions: sessions || [] };
  const [old] = await readKeys([dir]);
  if (!old) return null;
  if (old.cases) old.cases = pruneCases(old.cases.map(slimCase));
  await writeParts(dir, old, ["ui", ...PARTS], [dir]);
  return old;
}
let loadingScan = false,
  starting = null;
// Load the stored scan of the chosen game into `d.scan` / `s`.
async function loadScan() {
  if (!g || !d || d.scan) return;
  const dir = g.dir;
  loadingScan = true;
  try {
    const [x] = await readKeys(["scan:" + dir]);
    if (g?.dir === dir && !d.scan && x) s = d.scan = x;
  } finally {
    loadingScan = false;
  }
}
async function choose(i, lazy = false) {
  clearInterval(watcher);
  watcher = null;
  session = 0;
  selected.clear();
  if (pending.size) await persist();
  state.selected = i;
  g = state.games[i];
  d = (g && (await record(g.dir))) || {
    profiles: [],
    history: [],
    ignored: [],
    sessions: [],
  };
  s = d.scan;
  detected = [];
  await storage("settings", state);
  if (!lazy) await loadScan();
  Guide.reopen();
}
async function job(op, arg = {}) {
  busy = true;
  main.setAttribute("aria-busy", "true");
  toast(
    {
      scan: "Scanning installed files",
      discover: "Reading local libraries",
      diagnose: "Reading logs",
      backup: "Verifying backup",
      restore: "Verifying archive",
    }[op] || "Working locally…",
  );
  try {
    return await call(op, { g, ...arg });
  } finally {
    busy = false;
    main.removeAttribute("aria-busy");
    // An error shown by an earlier action stays until it is dismissed.
    if (foot.className !== "sticky") foot.hidden = true;
  }
}
async function discover() {
  let r = await job("discover", { path: state.roots });
  state.errors = r.errors;
  state.libraries = r.libraries || [];
  for (let x of r.games) {
    let old = state.games.find((y) => y.dir === x.dir);
    if (old) Object.assign(old, x);
    else state.games.push(x);
  }
  if (!state.setup && setupPick == null) {
    // Preselect only when the choice is obvious: exactly one installed, supported game.
    let only = state.games.flatMap((x, i) =>
      x.supported && !x.missing ? [i] : [],
    );
    if (only.length === 1) state.selected = setupPick = only[0];
  }
  // The same game keeps its loaded record; reloading it would drop unsaved changes.
  if (!g || !d || state.games[state.selected] !== g)
    await choose(state.selected);
  else await storage("settings", state);
}
async function scan(deep = false) {
  let result,
    clicked = Date.now(),
    // The scan buttons show they are busy while their own scan runs.
    buttons = [
      ...document.querySelectorAll('[data-a="scan"], [data-a="full"]'),
    ];
  for (const b of buttons) b.disabled = true;
  try {
    result = await job("scan", { deep });
  } catch (e) {
    for (const b of buttons) b.disabled = false;
    state = (await storage("settings")) || state;
    g = state.games[state.selected];
    d = (await record(g.dir)) || d;
    await loadScan();
    s = d.scan;
    throw e;
  }
  toast("Saving and showing results…");
  s = d.scan = result;
  if (!state.setup) {
    state.setup = true;
    page = 0;
  }
  Guide.onScan();
  d.history.unshift(snapshot(s));
  d.history.length = Math.min(d.history.length, 40);
  selected.clear();
  controls = {};
  offset = 0;
  main.scrollTop = 0;
  await persist("scan", "history", "ui", "cases");
  render();
  if (scanEnd && s.count)
    localStorage.setItem(
      "handoffPerFile",
      String(Math.max(0, Date.now() - scanEnd) / s.count),
    );
  scanEnd = null;
  // Time from the click to the result on screen, not only the worker's time.
  toast(
    `${s.count.toLocaleString()} ${s.count === 1 ? "file" : "files"} · ${s.cached.toLocaleString()} hashes reused · ${((Date.now() - clicked) / 1000).toFixed(1)} s`,
  );
}
function go(i) {
  page = i;
  q = "";
  offset = filter = 0;
  controls = {};
  main.scrollTop = 0;
  render();
}
// First-run setup: find Steam, pick one game, scan it. Shown until the first scan
// finishes or the user skips it, and again from Settings → Game Library on request.
function welcome() {
  const libs = state.libraries || [],
    games = state.games.map((x, i) => ({ ...x, i })),
    steamGames = games.filter((x) => x.lib),
    listed = games.filter((x) => x.supported || !x.lib),
    others = games.filter((x) => !x.supported && x.lib),
    chosen = state.games[setupPick];
  const step = (n, title, body, done) =>
    `<div class="panel step${done ? " done" : ""}"><h2><span class="num">${done ? "✓" : n}</span>${esc(title)}</h2>${body}</div>`;
  const choice = (x) =>
    `<button class="choice${x.i === setupPick ? " active" : ""}" aria-pressed="${x.i === setupPick}" data-a="setup-pick" data-i="${x.i}"><span class="grow"><b>${esc(x.name)}</b><small>${esc(x.dir)}</small></span>` +
    (x.missing
      ? '<small class="High">Not installed</small>'
      : x.supported
        ? '<small class="tag">Full support</small>'
        : "<small>Basic checks</small>") +
    "</button>";
  const find = libs.length
    ? `<p>Found ${libs.length} Steam ${libs.length === 1 ? "library" : "libraries"} with ${steamGames.length} installed ${steamGames.length === 1 ? "game" : "games"}.</p>` +
      `<details><summary>Library folders</summary>${pre(libs)}</details>` +
      row(btn("Add another library", "library"))
    : "<p>Steam wasn't found automatically. Choose your Steam folder, or add a game folder directly.</p>" +
      row(
        btn(
          "Choose Steam folder",
          "library",
          "",
          games.length ? "" : "primary",
        ),
        btn("Add game folder", "manual"),
      );
  const list = games.length
    ? listed.map(choice).join("") +
      (others.length
        ? `<details${listed.length ? "" : " open"}><summary>Other Steam games (${others.length}) · basic checks only</summary>${others.map(choice).join("")}</details>`
        : "") +
      row(btn("My game isn't listed", "manual"))
    : "<p>No games found yet.</p>";
  const scanStep = !chosen
    ? "<p>Pick a game above.</p>"
    : chosen.missing
      ? `<p class="High">${esc(chosen.name)} isn't installed at this location. Pick another game or connect its drive.</p>`
      : `<p>ModScope indexes the mods for ${esc(chosen.name)} and checks their dependencies. It only reads files: your game, mods and launcher stay unchanged.</p>` +
        (chosen.extra?.length ? pre(chosen.extra) : "") +
        row(
          btn("Scan " + chosen.name, "scan", "", "primary"),
          btn("Add mod folder", "extra", setupPick),
        ) +
        "<p><small>Keep mods outside the game and Workshop folders? Add their parent folder before scanning.</small></p>";
  return (
    '<div class="welcome"><p>Three steps to your first scan. Everything runs on this computer.</p>' +
    step(1, "Find your games", find, libs.length || games.length) +
    step(2, "Pick a game", list, chosen) +
    step(3, "Scan", scanStep, false) +
    row(btn("Skip setup", "setup-skip")) +
    (state.errors?.length
      ? `<details><summary>Discovery warnings (${state.errors.length})</summary>${pre(state.errors)}</details>`
      : "") +
    "</div>"
  );
}
const safety = () =>
  '<p class="note">Test changes on a copy of your playset and saves. <button class="link" data-a="safety">Learn more</button></p>';
function render() {
  $("nav").hidden = !state.setup;
  if (!state.setup) {
    $("header").innerHTML = '<h1 class="grow">Welcome to ModScope</h1>';
    main.innerHTML = welcome();
    return;
  }
  const group = groupOf(g ? page : 1);
  $("nav").innerHTML = groups
    .map(
      (x) =>
        // With no game, only Settings (where games are added) can open.
        `<button class="${x === group ? "active" : ""}" data-a="nav" data-i="${x[2][0]}"${!g && x[0] !== "Settings" ? ' disabled title="Add a game first"' : ""}><svg viewBox="0 0 24 24"><path d="${paths[x[1]]}"/></svg>${x[0]}</button>`,
    )
    .join("");
  $("header").innerHTML =
    `<h1 class="grow">${group[0]}</h1>` +
    (g
      ? select(
          "game",
          state.games.map((x) => x.name),
          state.selected,
        ) +
        btn("Quick scan", "scan", "", "primary") +
        btn("Full scan", "full")
      : "");
  if (page === 1 || !g) {
    main.innerHTML =
      (g ? tabs() : "") +
      panel(
        "Find your games",
        "<p>Choose a Steam root or a library containing steamapps. For a manual game, select the game installation first, then add the folder containing its mods.</p>" +
          row(
            btn("Discover Steam", "discover"),
            btn("Add library", "library"),
            btn("Add game", "manual", "", "primary"),
            btn("Run setup again", "setup-again"),
          ) +
          (state.errors?.length
            ? '<p class="bad">' + join(state.errors) + "</p>"
            : ""),
      ) +
      state.games
        .map((x, i) =>
          panel(
            x.name,
            row(
              '<span class="grow">' + esc(x.dir) + "</span>",
              btn("Select", "choose", i),
              btn("Add mod folder", "extra", i),
            ) +
              "Steam " +
              esc(x.id) +
              " · Build " +
              esc(x.build) +
              (x.missing ? " · Installation missing" : "") +
              (x.extra?.length
                ? "<p>Extra mod folders: " + join(x.extra) + "</p>"
                : ""),
          ),
        )
        .join("");
    return;
  }
  if (page !== 11 && !s && loadingScan) {
    main.innerHTML = tabs() + panel(g.name, "<p>Loading saved results…</p>");
    return;
  }
  if (page !== 11 && !s) {
    main.innerHTML =
      tabs() +
      panel(
        g.name,
        "<p>Run a quick scan to index installed mods and check dependencies. If mods live elsewhere, add their parent folder first. Scans leave game files untouched.</p>" +
          row(
            btn("Add mod folder", "extra", state.selected),
            btn("Configure paths", "nav", 11),
            btn("Scan now", "scan", "", "primary"),
          ),
      );
    return;
  }
  main.innerHTML =
    tabs() +
    ModLists.banner() +
    [
      dashboard,
      null,
      manager,
      () =>
        row(
          // Opens Dashboard › Investigation: the label says where it goes.
          btn(
            Guide.currentCase()
              ? "Open the investigation"
              : "Start an investigation",
            Guide.currentCase() ? "guide-return" : "guide-new",
          ),
        ) + compat(),
      order,
      () => Guide.lab() + (Guide.currentCase() ? "" : lab()),
      () =>
        row(
          btn(
            "Investigate a problem",
            Guide.currentCase() ? "guide-return" : "guide-new",
          ),
        ) + crash(),
      saves,
      profiles,
      () => historyView() + Guide.history(),
      reports,
      settings,
      Guide.view,
      Optimise.view,
      Patch.view,
      ModLists.view,
      Lean.view,
      Launch.view,
    ][page]();
}

const labels = [
  "Open",
  "Investigating",
  "Confirmed conflict",
  "Expected behaviour",
  "False positive",
  "Resolved",
  "Ignore for this configuration",
];
const names = (ids) => ids.map((i) => s.mods[i]?.name);
// The first few mod names, then "+N more".
const few = (ids, n = 5) =>
  join(names(ids.slice(0, n))) +
  (ids.length > n ? " +" + (ids.length - n).toLocaleString() + " more" : "");
let ignoredSet = { list: null, n: -1, set: null };
function status(f) {
  const r = d.reviews?.[f.id];
  if (r != null) return r;
  const list = d.ignored || [];
  if (ignoredSet.list !== list || ignoredSet.n !== list.length)
    ignoredSet = { list, n: list.length, set: new Set(list) };
  return ignoredSet.set.has(f.id) ? 6 : 0;
}
// Per scan: each finding's index and its lower-case search text, built once.
let findingIndex = { list: null, at: null, text: null };
function indexed() {
  if (findingIndex.list !== s.findings)
    findingIndex = {
      list: s.findings,
      at: new Map(s.findings.map((f, i) => [f, i])),
      text: new Map(),
    };
  return findingIndex;
}
function searchText(f) {
  const x = indexed();
  let v = x.text.get(f);
  if (v == null)
    x.text.set(
      f,
      (v = [
        f.title,
        f.rule,
        f.file,
        ...names(f.ids),
        ...f.ids.map((i) => s.mods[i].id),
      ]
        .join(" ")
        .toLowerCase()),
    );
  return v;
}
const openIssues = () => s.findings.filter((f) => status(f) <= 2);
const medium = (x) => (x === "Moderate" ? "Medium" : x);
const confidence = (x) =>
  ({ Weak: "Low", Strong: "High" })[x] || x || "Unknown";
function finding(f) {
  const state = status(f);
  return (
    '<div class="item">' +
    row(
      '<span class="' +
        esc(f.severity) +
        '">' +
        esc(medium(f.severity)) +
        "</span>",
      "<small>" + esc(confidence(f.strength)) + " confidence</small>",
      btn("Evidence", "finding", indexed().at.get(f), "compact"),
    ) +
    "<h3>" +
    esc(f.title) +
    "</h3><small>" +
    few(f.ids) +
    (f.file ? " · " + esc(f.shown || f.file) : "") +
    "</small><div>" +
    esc(f.action) +
    "</div>" +
    (state ? "<b>Your label · " + esc(labels[state]) + "</b>" : "") +
    "</div>"
  );
}
function changeList(list, max = 80) {
  return list.length
    ? "<ul>" +
        list
          .slice(0, max)
          .map((x) => "<li>" + esc(x) + "</li>")
          .join("") +
        "</ul>" +
        (list.length > max
          ? "<details><summary>Show " +
            (list.length - max) +
            " more</summary>" +
            pre(list.slice(max).join("\n")) +
            "</details>"
          : "")
    : "<p>No recorded differences.</p>";
}
function dashboard() {
  const a = openIssues(),
    alerts = a.filter((x) => x.severity !== "Informational"),
    t = s.stats || {};
  const installed = t.installed ?? s.mods.filter((x) => !x.missing).length,
    active = t.active ?? s.mods.filter((x) => x.enabled).length;
  const unknown = t.unknown ?? s.mods.filter((x) => x.enabled == null).length;
  let metrics = [
    ["Installed", installed],
    ["Active", unknown && !active ? "Unknown" : active],
    // The same count as Findings › Open reviews, so the two pages agree.
    ["Open in Findings", a.length.toLocaleString()],
    ["Confirmed issues", t.confirmed],
    ["Potential issues", t.potential],
    ["Expected overrides", t.expected],
  ];
  let title = row(
    '<h2 class="grow">' + esc(g.name) + "</h2>",
    g.id ? btn("Launch via Steam", "launch") : "",
    btn(
      Guide.currentCase() ? "Resume investigation" : "Investigate a problem",
      Guide.currentCase() ? "guide-return" : "guide-new",
      "",
      "primary",
    ),
  );
  const profile = esc(
    current()?.name ||
      (Array.isArray(g.order) ? "Manual checklist" : "Live scan"),
  );
  return (
    title +
    "<p>Build " +
    esc(s.build) +
    (s.version ? " · Version " + esc(s.version) : "") +
    " · Profile " +
    profile +
    " · Scanned " +
    date(s.time) +
    "</p>" +
    (g.missing
      ? '<p class="High">The game installation is unavailable. Connect its drive or select the current installation.</p>'
      : "") +
    (!s.stats
      ? '<p class="Moderate">Older scan. Rescan to refresh diagnostics and coverage.</p>'
      : "") +
    (!installed
      ? panel(
          "No installed mods detected",
          "<p>Check the parent folder that contains your mods. Rescan after adding another location.</p>" +
            btn("Add mod folder", "extra", state.selected),
        )
      : "") +
    '<div class="grid">' +
    metrics
      .map(
        ([k, v]) =>
          '<div class="panel">' +
          esc(k) +
          '<span class="metric">' +
          esc(v) +
          "</span></div>",
      )
      .join("") +
    "</div>" +
    panel(
      "Analysis coverage",
      "<p>" +
        esc(s.coverage) +
        "</p>" +
        row(
          esc(s.count.toLocaleString()) + " files",
          esc(t.parsed) + " metadata parsed",
          esc(t.partial) + " partial",
          installed -
            (t.parsed || 0) -
            (t.partial || 0) +
            " without verified metadata",
          esc(unknown) + " activation unknown",
          esc(t.missing) + " missing dependencies",
        ) +
        (s.errors.length || s.omitted
          ? '<details><summary class="Moderate">Partial coverage · ' +
            s.errors.length +
            " warnings · " +
            s.omitted +
            " findings omitted</summary>" +
            list(s.errors) +
            "</details>"
          : "") +
        row(
          btn("Confirm enabled set", "nav", 4),
          btn("Review findings", "nav", 3),
          btn("Stability Lab", "nav", 5),
        ) +
        "<details><summary>Capabilities and limitations</summary><p>Counts include findings you have labelled.</p>" +
        Object.entries(s.capabilities || {})
          .map(
            ([k, v]) =>
              '<div class="item"><b>' + esc(k) + "</b> · " + esc(v) + "</div>",
          )
          .join("") +
        "</details>",
    ) +
    '<div class="split">' +
    panel(
      "Recommended reviews",
      (unknown
        ? "<p>Confirm activation in Load Order before testing.</p>"
        : "") +
        (alerts
          .slice(0, 5)
          .map((f) => finding(f))
          .join("") || "<p>No open warnings in scanned data.</p>" + safety()),
    ) +
    "<div>" +
    panel(
      "Recent changes",
      row(btn("Compare snapshots", "nav", 9)) +
        (d.history[1]
          ? changeList(changes(d.history[1], s), 5)
          : "<p>This is the first retained scan.</p>"),
    ) +
    panel(
      "Observed stability",
      d.lab
        ? esc(d.lab.done || "In progress") +
            " · " +
            d.lab.history.length +
            " trials"
        : d.trials?.length
          ? esc(d.trials[0].done || "Archived")
          : "No trials recorded.",
    ) +
    "</div></div>"
  );
}
const filters = [
  "All mods",
  "Enabled",
  "Disabled",
  "Unknown state",
  "Dependencies",
  "Overlaps",
  "Workshop",
  "Local",
  "Duplicates",
  "Version",
  "Crash mentions",
  "Modified in 7 days",
  "Missing folders",
  "Partial or incomplete",
];
function pager(n) {
  return row(
    offset ? btn("Previous", "prev") : "",
    `${n ? (offset + 1).toLocaleString() : 0}–${Math.min(n, offset + 80).toLocaleString()} of ${n.toLocaleString()}`,
    offset + 80 < n ? btn("Next", "next") : "",
  );
}
function manager() {
  let by = s.mods.map(() => new Set()),
    counts = s.mods.map(() => 0);
  for (let f of s.findings)
    for (let i of f.ids) {
      by[i].add(f.category);
      if (["Files", "Definitions"].includes(f.category)) counts[i]++;
    }
  let rows = s.mods
    .map((m, i) => ({
      i,
      m,
      c: [
        m.enabled == null ? "Unknown" : m.enabled ? "On" : "Off",
        m.pos,
        m.name,
        m.version,
        m.requires.length,
        counts[i],
        m.updated * 1000 || m.modified,
        (m.workshop ? "Workshop" : "Local") +
          " · " +
          (m.status || (m.missing ? "Missing" : "Installed")),
      ],
    }))
    .filter(
      ({ m, i }) =>
        m.alias.some((x) => x.includes(q.toLowerCase())) &&
        [
          true,
          m.enabled,
          m.enabled === false,
          m.enabled == null,
          by[i].has("Dependency"),
          counts[i],
          m.workshop,
          !m.workshop,
          by[i].has("Duplicate"),
          by[i].has("Version"),
          diag()?.rank.some((x) => x.name === m.name),
          Date.now() - m.modified < 604800000,
          m.missing,
          // Same test as the Dashboard's "partial" count.
          m.partial ||
            m.metadataState === "Invalid" ||
            /partial|incomplete|empty|unsupported/i.test(m.status),
        ][filter],
    );
  rows.sort(
    (a, b) =>
      String(a.c[sort] ?? "").localeCompare(
        String(b.c[sort] ?? ""),
        undefined,
        { numeric: true },
      ) * (reverse ? -1 : 1),
  );
  return (
    row(
      input("search", "Search name, ID, path", q),
      select("filter", filters, filter),
      `<button data-a="multi" ${selected.size ? "" : "disabled"}>Inspect selected (${selected.size})</button>`,
      Workshop.button(),
    ) +
    pager(rows.length) +
    table(
      [
        '<span class="sr-only">Select</span>',
        ...[
          "State",
          "#",
          "Mod",
          "Version",
          "Needs",
          "Overlaps",
          "Updated / modified",
          "Source",
        ].map(
          (x, i) =>
            (i === sort
              ? `<th aria-sort="${reverse ? "descending" : "ascending"}">`
              : "<th>") +
            btn(
              x + (i === sort ? (reverse ? " ↓" : " ↑") : ""),
              "sort",
              i,
              "compact",
            ) +
            "</th>",
        ),
      ],
      rows
        .slice(offset, offset + 80)
        .map(({ i, c, m }) =>
          tr([
            `<input type="checkbox" data-check="${i}" aria-label="Select" ${selected.has(i) ? "checked" : ""}>`,
            ...c.map((x, n) =>
              n === 2 ? btn(x, "mod", i, "compact") : n === 6 ? dt(m) : esc(x),
            ),
          ]),
        )
        .join(""),
    ) +
    (rows.length
      ? ""
      : '<p class="note">No mods match this search or filter.</p>')
  );
}

let controls = {};
// The type and extension choices, built once per scan.
let setsFor = { list: null };
function sets(ext) {
  if (setsFor.list !== s.findings)
    setsFor = {
      list: s.findings,
      category: ["All types", ...new Set(s.findings.map((x) => x.category))],
      extension: [
        "Any extension",
        ...new Set(
          s.findings.map(ext).filter((x) => x && /^\w{1,10}$/.test(x)),
        ),
      ],
    };
  return { category: setsFor.category, extension: setsFor.extension };
}
function compat() {
  let prev = d.history[1]?.issues,
    existing = new Set(prev?.map((x) => x.key));
  const ext = (f) => f.file?.split(".").pop()?.toLowerCase();
  const choices = {
    filter: [
      "Open reviews",
      "All findings",
      "Expected overrides",
      "New since last scan",
      "Unsupported or uncertain",
      ...labels,
    ],
    severity: [
      "Any severity",
      "Critical",
      "High",
      "Medium",
      "Low",
      "Informational",
    ],
    confidence: [
      "Any confidence",
      "Confirmed",
      "High",
      "Moderate",
      "Low",
      "Unknown",
    ],
    ...sets(ext),
  };
  const rows = s.findings.filter((f) => {
    let id = controls.filter || 0;
    if (
      ![
        status(f) <= 2,
        true,
        f.expected,
        prev && f.severity !== "Informational" && !existing.has(f.key),
        f.strength === "Unknown" ||
          /unsupported|unknown|unavailable/i.test(f.scope + " " + f.title),
      ][id] &&
      status(f) !== id - 5
    )
      return false;
    for (let [k, v] of Object.entries({
      severity: medium(f.severity),
      confidence: confidence(f.strength),
      category: f.category,
      extension: ext(f),
    }))
      if (controls[k] && choices[k][controls[k]] !== v) return false;
    return !q || searchText(f).includes(q.toLowerCase());
  });
  if (offset >= rows.length) offset = 0;
  return (
    row(
      input("search", "Search mod, key, file", q),
      btn("Conflict pairs", "pairs"),
      btn("Graph", "graph"),
      btn("Open load order", "nav", 4),
      Tiger.button(),
    ) +
    row(
      ...Object.entries(choices).map(([k, v]) =>
        select(k, v, controls[k] || 0),
      ),
    ) +
    (s.omitted
      ? `<p class="note">${s.findings.length.toLocaleString()} shown of ${(s.findings.length + s.omitted).toLocaleString()} findings. The rest are over the evidence limit; see Partial coverage on the Dashboard.</p>`
      : "") +
    pager(rows.length) +
    panel(
      "Evidence and next steps",
      rows
        .slice(offset, offset + 80)
        .map((f) => finding(f))
        .join("") ||
        (controls.filter === 3 && !prev
          ? "A second scan is needed to compare findings."
          : "No matching findings."),
    )
  );
}
function order() {
  return (
    panel(
      "Launcher checklist",
      "<p>Check enabled mods in their current order. Save to ModScope for guided tests. This never edits the game. Pins constrain the suggested positions.</p>" +
        row(
          btn("Import mod list", "loadList"),
          d.before ? btn("Undo checklist change", "undoList") : "",
          btn("Select all", "all"),
          btn("Clear", "none"),
          btn("Save & rescan", "enabled", "", "primary"),
          btn("Suggested order", "suggest"),
        ) +
        table(
          ["Enabled", "Pin", "Position", "Name", "Required providers"],
          s.mods
            .map((m, i) =>
              tr([
                `<input type="checkbox" class="on" aria-label="Enable ${esc(m.name)}" ${m.enabled ? "checked" : ""}>`,
                `<input type="checkbox" class="pin" aria-label="Pin ${esc(m.name)}" ${g.pins?.includes(m.path) ? "checked" : ""}>`,
                `<input class="position" type="number" min="1" aria-label="Position ${esc(m.name)}" value="${i + 1}">`,
                esc(m.name) +
                  "<br><small>" +
                  esc(m.id) +
                  (m.enabled == null ? " · Activation unknown" : "") +
                  (m.missing ? " · Missing" : "") +
                  "</small>",
                // By name where the required mod is installed (packageIds otherwise).
                join(
                  (m.requires || []).map(
                    (r) =>
                      s.mods.find((x) =>
                        [x.id, x.workshop]
                          .filter(Boolean)
                          .map((k) => String(k).toLowerCase())
                          .includes(String(r).toLowerCase()),
                      )?.name || r,
                  ),
                ),
              ]),
            )
            .join(""),
        ),
    ) +
    panel(
      "Dependency edges",
      s.order.edges
        .map(
          (x) =>
            esc(s.mods[x.from].name) +
            " → " +
            esc(s.mods[x.to].name) +
            " · " +
            esc(x.type),
        )
        .join("<br>") ||
        // XCOM 2 (and 108600) requirements are checked, but they do not set the
        // load order, so they make no edge here (core/graph.js).
        (["268500", "108600"].includes(String(s.gameId)) &&
        s.mods.some((m) => m.requires?.length)
          ? "None identified. In this game a requirement only has to be installed and enabled; it does not set the load order. Requirements are listed in the Required providers column above."
          : "None identified."),
    )
  );
}

const modes = ["Delta", "Binary", "Baseline", "Pairs", "Regression", "Repeat"];
function lab() {
  let l = d.lab;
  let setup = panel(
    "Classic manual trials",
    "<p>Confirm the enabled set in Load Order first.</p>" +
      safety() +
      row(
        select("mode", modes, 0),
        input("objective", "Reproduction steps", d.symptom || ""),
        btn("Start manual trials", "start"),
      ) +
      "<details><summary>Keep essential mods enabled in every trial</summary><p>Select frameworks or a conversion needed for the save. Their requirements are included automatically, including in the baseline.</p>" +
      s.mods
        .map((m, i) =>
          m.enabled
            ? '<label><input class="essential" type="checkbox" value="' +
              i +
              '" ' +
              (m.builtin ? "checked" : "") +
              "> " +
              esc(m.name) +
              "</label>"
            : "",
        )
        .join("") +
      "</details>",
  );
  if (!l) return setup + symptomPanel();
  const delta = Trials.diff(
    { ...l, all: l.original },
    l.history.at(-1)?.ids || l.original,
    l.next,
  );
  let list = (ids) => ids.map((x) => l.names[x]),
    stale =
      (l.stateKey && l.stateKey !== investigationKey(s)) ||
      l.paths.some(
        (p, i) =>
          s.mods[i]?.path !== p || l.fingerprints[i] !== s.mods[i]?.digest,
      ) ||
      s.mods.length !== l.paths.length;
  return (
    panel(
      l.mode + " • " + l.objective,
      row(
        "Original " + l.original.length,
        "Candidates " + (l.current.length - (l.base?.length || 0)),
        "Essential " + (l.base?.length || 0),
        "Trials recorded " + l.history.length,
        l.queue.length + " queued in round",
      ) +
        (l.done
          ? "<b>" + esc(l.done) + "</b>" + pre(list(l.current))
          : stale
            ? "<p>Inventory changed. Finish and restart with current files.</p>"
            : "<p>" +
              esc(l.reason) +
              " Enable only these mods in your test playset.</p>" +
              pre({
                enable: list(delta.on),
                disable: list(delta.off),
                unchanged: delta.keep.length + delta.disabled.length,
              }) +
              "<details><summary>Full target</summary>" +
              pre(list(l.next).join("\n") || "No mods") +
              "</details>" +
              row(
                g.id ? btn("Launch game", "launch") : "",
                btn("Check logs", "nav", 6),
                btn(l.paused ? "Resume" : "Pause", "pause"),
                btn("End investigation", "end"),
              ) +
              (l.paused
                ? "Paused"
                : '<label><input type="checkbox" id="manualCheck"> I confirmed this list and order in the launcher</label>' +
                  input("note", "Observation") +
                  row(
                    ...[
                      "Pass",
                      "Fail",
                      "Inconclusive",
                      "Timed out",
                      "Invalid configuration",
                      "Cancelled",
                    ].map((x, i) => btn(x, "answer", i)),
                  ))) +
        row(
          btn("Original checklist", "original"),
          btn("Archive & finish", "archiveLab"),
        ),
    ) +
    panel(
      "Trial history",
      l.history
        .slice()
        .reverse()
        .map(
          (x) =>
            `<details><summary>${date(x.time)} · ${x.result} · ${esc(x.note)}</summary>${pre(list(x.ids))}</details>`,
        )
        .join(""),
    )
  );
}

function symptomPanel() {
  let reason =
    d.symptom && typeof troubleshoot === "function"
      ? troubleshoot(s, diag(), known(), d.symptom)
      : [];
  return panel(
    "What went wrong?",
    "<p>Describe the failure and when it occurred. Examples include a black map, infinite loading, a crash on a specific date or missing abilities after an update.</p>" +
      row(
        input("symptom", "Symptom or event", d.symptom || ""),
        btn("Review possible causes", "symptom"),
      ) +
      (d.symptom
        ? "<p>These are leads to verify in a separate playset. A change or log mention alone cannot identify a cause.</p>" +
          (reason
            .slice(0, 15)
            .map(
              (x) =>
                '<div class="item"><b>' +
                esc(x.name) +
                "</b><p>" +
                join(x.reasons) +
                "</p>" +
                esc(x.action) +
                "</div>",
            )
            .join("") ||
            "No matching evidence. Compare a working snapshot and collect a fresh log.")
        : ""),
  );
}
function crash() {
  let a = diag(),
    rows =
      a?.groups.filter((x) => x.key.toLowerCase().includes(q.toLowerCase())) ||
      [];
  return (
    panel(
      "Local log analysis",
      "<p>Drop a diagnostic file here or select a log folder. Monitoring checks the configured folders for changes every 5 seconds. Logs stay on this device.</p>" +
        row(
          btn("Open log", "log"),
          btn("Import directory", "logdir"),
          btn("Find recent", "recent"),
          btn(watcher ? "Stop monitoring" : "Monitor", "watch"),
          btn("Isolate mods", "nav", 5),
        ) +
        (detected.length
          ? row(
              select(
                "detected",
                detected.map((x) => date(x.time) + " " + x.file),
                // The newest error.log, where the game reports script errors.
                Math.max(
                  0,
                  detected.findIndex((x) => /[\\/]error\.log$/i.test(x.file)),
                ),
              ),
              btn("Analyse selected", "detected"),
            )
          : s.logs.length
            ? join(s.logs)
            : "<p>No log location detected. Open a log or add a folder in Settings and rescan.</p>"),
    ) +
    symptomPanel() +
    (a
      ? row(
          select(
            "session",
            d.sessions.map((x) => date(x.time) + " • " + x.lines + " lines"),
            session,
          ),
          btn("Compare older session", "compareLogs"),
        ) +
        panel(
          "Possible associations",
          "<p>Ordered by the strongest association. A file owner or reporting mod may only be affected by the underlying problem. Repetition does not strengthen a match.</p>" +
            (a.time < s.time
              ? '<p class="Moderate">This log was analysed before your latest scan. Reimport it to refresh ownership.</p>'
              : "") +
            (a.sessions?.length
              ? "<details><summary>Detected sessions</summary>" +
                pre(a.sessions) +
                "</details>"
              : "") +
            (a.rank
              .slice(0, 15)
              .map(
                (x) =>
                  '<div class="item"><b>' +
                  esc(x.name) +
                  "</b> · " +
                  esc(confidence(x.strength)) +
                  " confidence · " +
                  esc(x.activation || "Unknown activation") +
                  "<br>" +
                  join(x.roles || []) +
                  " · " +
                  join(x.tokens.slice(0, 12)) +
                  "</div>",
              )
              .join("") || "Cause unknown. No indexed terms matched.") +
            (a.truncated
              ? '<p class="Moderate">Log analysis truncated. Inspect the source report.</p>'
              : "") +
            (a.errors.length ? pre(a.errors) : "") +
            (a.dropped
              ? "Omitted lines beyond group limit: " +
                a.dropped.toLocaleString()
              : ""),
        ) +
        row(input("search", "Search diagnostic messages", q)) +
        pager(rows.length) +
        rows
          .slice(offset, offset + 80)
          .map(
            (x) =>
              "<details><summary>" +
              x.count +
              "× &nbsp; " +
              esc(x.key) +
              "</summary><p>" +
              esc(x.category) +
              " · " +
              esc(medium(x.severity)) +
              " · " +
              esc(confidence(x.strength)) +
              " confidence</p>" +
              (x.fix
                ? "<p><b>Suggested fix</b> · " +
                  esc(confidence(x.fix.strength)) +
                  " confidence<br>" +
                  esc(x.action) +
                  "<br><small>" +
                  esc(x.fix.basis) +
                  " Try it in a duplicate playset first.</small></p>" +
                  (x.guidance ? "<p>" + esc(x.guidance) + "</p>" : "")
                : esc(x.action || "Verify in a duplicate playset.")) +
              pre({
                first: x.first,
                last: x.last,
                matches:
                  x.matches || x.evidence.map(([i, t]) => [a.names[i], t]),
                stack: x.stack,
                context: x.context,
              }) +
              "</details>",
          )
          .join("")
      : "")
  );
}
function saves() {
  const readable = ["294100", "1158310"].includes(g.id);
  return panel(
    "Save compatibility",
    "<p>Removing persistent items, map changes, classes or scripts can damage a campaign. Use a separate copy and check Steam Cloud before testing. ModScope never writes saves.</p>" +
      (readable
        ? ""
        : "<p>Save reading isn't available for this game yet. Compare the profile you played with instead.</p>") +
      row(
        readable
          ? btn(
              g.id === "294100"
                ? "Inspect XML save"
                : "Inspect plaintext CK3 save",
              "save",
              "",
              "primary",
            )
          : "",
        btn("Compare profiles", "nav", 8),
      ),
  );
}
function profiles() {
  return (
    panel(
      "Metadata snapshots",
      "<p>Snapshots record fingerprints and load lists. Restore loads a ModScope checklist only. Original files, versions and launcher settings must be restored separately.</p>" +
        row(
          input("profile", "Profile name"),
          btn("Capture", "capture", "", "primary"),
          btn("Import JSON", "importProfile"),
          btn("Back up installed files", "backup"),
          btn("Recover archive", "recover"),
        ),
    ) +
    d.profiles
      .map((x, i) =>
        panel(
          x.name +
            (x.working ? " · Known working" : "") +
            (x.id === d.active ? " · Selected" : ""),
          // Captured when the button was pressed; the scan may be older.
          "<p>" +
            [
              "Captured " + date(x.captured || x.time),
              x.captured && x.captured - x.time > 60000
                ? "from the scan of " + date(x.time)
                : "",
              x.mods.length.toLocaleString() +
                (x.mods.length === 1 ? " entry" : " entries"),
              esc(x.notes || ""),
            ]
              .filter(Boolean)
              .join(" · ") +
            "</p>" +
            row(
              ...[
                "Edit",
                "Working",
                "Compare",
                "Restore",
                "Duplicate",
                "Export",
                "Delete",
              ].map((k) => btn(k, k, i, "compact")),
            ),
        ),
      )
      .join("")
  );
}
function historyView() {
  return (
    panel(
      "What changed since my game last worked?",
      known()
        ? "<p>" +
            esc(known().name) +
            " · " +
            date(known().time) +
            " · A change alone cannot establish the cause.</p>" +
            changeList(changes(known(), s))
        : "<p>Mark a successful snapshot as Working in Profiles.</p>" +
            btn("Open profiles", "nav", 8),
    ) +
    panel(
      "Returning issues",
      typeof returned === "function" && d.history.length > 2
        ? changeList(returned(s, d.history))
        : "At least three scans are needed to identify returning issues.",
    ) +
    panel(
      "Scan timeline",
      d.history
        .map(
          (x, i) =>
            `<details><summary>${date(x.time)} · ${x.mods.length} mods · Build ${esc(x.build)}</summary>${pre(i === d.history.length - 1 ? "First retained snapshot" : changes(d.history[i + 1], x))}</details>`,
        )
        .join(""),
    ) +
    (d.trials?.length ? panel("Archived investigations", pre(d.trials)) : "")
  );
}
const formats = ["Plain text", "JSON", "Markdown", "HTML", "Forum summary"];
function report() {
  let r = {
    game: g.name,
    investigation: Guide.summary(),
    build: s.build,
    version: s.version,
    profile: current()?.name,
    coverage: s.coverage,
    limitations:
      "Installed overlaps include inactive mods. Attribution is correlation. No launcher writes.",
    warnings: s.errors.length,
    omitted: s.omitted,
    changed: changes(known(), s),
    mods: s.mods.map(
      ({ name, id, workshop, version, enabled, pos, requires }) => ({
        name,
        id,
        workshop,
        version,
        enabled,
        pos,
        requires,
      }),
    ),
    findings: openIssues().map((f) => [
      f.id,
      f.severity,
      f.strength,
      f.title,
      names(f.ids),
      f.action,
      f.rule,
      f.consequence,
      labels[status(f)],
    ]),
    associations: diag()?.rank.map(({ name, roles, strength, activation }) => ({
      name,
      roles,
      strength,
      activation,
    })),
    analysis: s.stats,
    capabilities: s.capabilities,
    evidence: diag()
      ?.groups.slice(0, 100)
      .map((x) => [x.category, x.count, x.first.line]),
    tests: d.lab?.history.map((x) => [
      x.result,
      x.ids.map((i) => d.lab.names[i]),
    ]),
  };
  const clean = (str) =>
    str
      .replace(
        /(?:[A-Za-z]:[\\/]|\/(?:home|Users|mnt|media|tmp|workspace)\/|\\\\)[^"\n]*/gi,
        "[path]",
      )
      .replace(/[\w.+-]+@[\w.-]+/g, "[email]");
  let str =
    fmt === 0 || fmt === 2
      ? clean(readable(r, fmt === 2))
      : fmt === 4
        ? [
            g.name + " · build " + (s.build || "?"),
            s.mods.length + " installed entries",
            // Severity, title, mods and next step: no ids or rule keys.
            ...r.findings
              .slice(0, 5)
              .map(([, sev, , title, mods, action]) =>
                [medium(sev), title, mods, action && "Next: " + action]
                  .filter(Boolean)
                  .join(" · "),
              ),
            ...(r.associations
              ?.slice(0, 3)
              .map((x) => "Log association: " + x.name) || []),
            r.limitations,
          ].join("\n")
        : JSON.stringify(
            r,
            (_, v) => (typeof v === "string" ? clean(v) : v),
            2,
          );
  if (fmt === 4) str = clean(str);
  return fmt === 3
    ? '<!doctype html><meta charset="utf-8"><title>ModScope report</title>' +
        html(clean(readable(r, true)))
    : str;
}
// The Markdown report as plain HTML: headings, lists and paragraphs.
function html(md) {
  let out = [],
    items = [];
  const flush = () =>
    items.length && (out.push("<ul>" + items.join("") + "</ul>"), (items = []));
  for (let line of md.split("\n")) {
    let h = /^(#{1,3}) (.*)/.exec(line),
      li = /^[-*] (.*)/.exec(line);
    if (li) {
      items.push("<li>" + esc(li[1]) + "</li>");
      continue;
    }
    flush();
    if (h) out.push(`<h${h[1].length}>${esc(h[2])}</h${h[1].length}>`);
    else if (line.trim()) out.push("<p>" + esc(line) + "</p>");
  }
  flush();
  return out.join("\n");
}
// Plain text and Markdown reports read as a summary rather than a data dump.
// What kind of check produced a finding, in words, for the Evidence dialog.
function ruleLabel(f) {
  const by = {
    files: "File comparison",
    dependency: "Requirement check",
    version: "Version check",
    order: "Load order rule",
    ck3: "Script definitions",
    xcom: "XCOM configuration",
    rimworld: "RimWorld definitions",
    references: "Reference check",
    syntax: "Syntax check",
    loc: "Localisation keys",
  };
  return by[String(f.rule || "").split(".")[0]] || f.category + " check";
}
function readable(r, md) {
  const h = (t) => (md ? "## " + t : t + "\n" + "-".repeat(t.length)),
    li = (t) => (md ? "- " : "  • ") + t,
    active = r.mods.filter((m) => m.enabled),
    out = [
      md ? "# ModScope report: " + r.game : "ModScope report: " + r.game,
      "",
      "Build " +
        (r.build || "unknown") +
        (r.version ? " · version " + r.version : "") +
        (r.profile ? " · profile " + r.profile : ""),
      r.mods.length + " installed mods, " + active.length + " enabled",
      "Coverage: " + (r.coverage || "unknown"),
      "",
      h("Open findings (" + r.findings.length + ")"),
      ...(r.findings.length
        ? r.findings.map(([, severity, , title, mods, action]) =>
            li(
              medium(severity) +
                " · " +
                title +
                (mods?.length ? " · " + mods.join(", ") : "") +
                (action ? ". " + action : ""),
            ),
          )
        : [li("None")]),
    ];
  if (r.associations?.length)
    out.push(
      "",
      h("Log associations"),
      ...r.associations
        .slice(0, 10)
        .map((x) => li(x.name + " · " + x.strength)),
    );
  if (r.tests?.length)
    out.push(
      "",
      h("Trials"),
      ...r.tests.map(([result, mods]) => li(result + " · " + mods.join(", "))),
    );
  if (r.changed?.length)
    out.push(
      "",
      h("Changes since working profile"),
      ...r.changed.slice(0, 40).map(li),
    );
  if (active.length)
    out.push(
      "",
      h("Enabled mods in order"),
      ...active
        .sort((a, b) => (a.pos ?? 1e9) - (b.pos ?? 1e9))
        .map((m) =>
          li(
            (m.pos ?? "?") + ". " + m.name + (m.version ? " " + m.version : ""),
          ),
        ),
    );
  out.push("", "Note: " + r.limitations);
  return out.join("\n");
}
function reports() {
  return panel(
    "Diagnostic report",
    "<p>Raw logs, notes and installation paths are excluded. Review potentially identifying names and tokens before sharing.</p>" +
      row(
        select("format", formats, fmt),
        btn("Export report", "report", "", "primary"),
      ) +
      // The HTML report is shown as it will read; its text is escaped by html().
      (fmt === 3
        ? '<div class="report-html" tabindex="0">' +
          report().replace(/^<!doctype html>.*?<\/title>/s, "") +
          "</div>"
        : pre(report())),
  );
}
// Shows which game data folder the last scan used and where it was found, so a wrong or
// redirected Documents folder is visible instead of silently producing an empty scan.
function userFolder(u) {
  if (!u?.path) return "";
  return (
    `<p><strong>Data folder:</strong> ${esc(u.path)} ` +
    (u.found
      ? `<span class="good">(${esc(u.source)})</span>`
      : `<span class="High">(not found. Use Change data folder to choose it)</span>`) +
    "</p>" +
    (u.candidates?.length > 1
      ? "<details><summary>Folders checked</summary>" +
        pre(
          u.candidates
            .map(
              (c) =>
                (c.exists ? "found   " : "missing ") +
                c.path +
                "  [" +
                c.source +
                "]",
            )
            .join("\n"),
        ) +
        "</details>"
      : "")
  );
}
// Games whose data folder and activation file can be chosen by hand.
const customPaths = [
  "1158310",
  "268500",
  "294100",
  "108600",
  "400750",
  "261550",
  "489830",
  "377160",
];
// Every game with a definition in core/games (marked by discovery).
const defined = () => g.supported || customPaths.includes(g.id);
const field = (id, label, v = "", hint = label) =>
  `<label class="field"><small>${esc(label)}</small><input id="${id}" placeholder="${esc(hint)}" aria-label="${esc(label)}" value="${esc(v)}"></label>`;
// Custom paths as a readable list instead of a raw JSON dump.
function overrides() {
  const items = [
    ["Data folder override", g.user],
    ["Activation file", g.config],
    ["Extra mod folders", g.extra],
    ["Extra log folders", g.logs],
  ].map(([k, v]) => {
    const list = [v].flat().filter(Boolean);
    return (
      "<li><b>" +
      k +
      ":</b> " +
      (list.length
        ? list.map(esc).join(", ")
        : '<span class="muted">none</span>') +
      "</li>"
    );
  });
  return '<ul class="overrides">' + items.join("") + "</ul>";
}
function settings() {
  return (
    panel(
      "Game paths and scan limits",
      "<p><b>Game folder:</b> " +
        esc(g.dir) +
        "</p>" +
        userFolder(s?.userDir) +
        overrides() +
        row(
          defined() ? btn("Change data folder", "user") : "",
          defined() ? btn("Activation file", "config") : "",
          btn("Add log folder", "logs"),
          g.id === "1158310"
            ? btn("Export environment report", "envreport")
            : "",
          btn("Reset overrides", "reset"),
        ) +
        (g.id === "1158310"
          ? "<small>Environment report: lists which launcher files exist and how they are structured, so ModScope can be matched to your setup. It contains no mod or playset names, and home and Documents paths are replaced with placeholders. Review it before sharing.</small>"
          : "") +
        row(
          field(
            "version",
            "Game version",
            g.version,
            s?.version ? "Detected: " + s.version : "e.g. 1.12.4",
          ),
          // A number box shows the 16–4096 range instead of clamping silently.
          `<label class="field"><small>Text limit per file (KiB)</small><input id="limit" type="number" min="16" max="4096" step="1" aria-label="Text limit per file (KiB)" value="${esc(g.limit || 1024)}"></label>`,
          btn("Save & scan", "apply"),
        ) +
        esc(
          {
            400750: "Gates of Hell activation reads options.set.",
            261550: "Use LauncherData.xml for single-player activation.",
            108600: "Choose a server INI with a Mods entry.",
            268500: "AML list order may differ from launch order.",
          }[g.id] || "",
        ) +
        (g.id === "268500"
          ? `<label><input id="wotc" type="checkbox" ${(s?.wotc ?? g.wotc) ? "checked" : ""}> XCOM 2 War of the Chosen paths${g.wotcManual ? "" : " <small>(detected)</small>"}</label>`
          : "") +
        "<small>Text limit in KiB per file (16–4096). Rescan after changing folders. A saved checklist overrides the activation file until Reset overrides.</small>",
    ) +
    Community.view() +
    panel(
      "Local rules",
      '<p>JSON array. Each entry requires game, mod, other and type (requires, before, after, incompatible, optional or patch). Optional SemVer range, otherRange, gameRange, source and action. A message entry needs game, mod, type "message" and text, with optional severity (Informational, Low, Moderate or High), and shows as an Advice finding. A local rule replaces built-in and community rules about the same pair of mods. Save replaces this game’s collection.</p><label class="sr-only" for="rules">Local rules (JSON)</label><textarea id="rules" aria-label="Local rules (JSON)">' +
        esc(JSON.stringify(g.rules || [], null, 2)) +
        "</textarea>" +
        row(
          btn("Validate & rescan", "rules"),
          btn("Read JSON", "readRules"),
          btn("Export rules", "exportRules"),
        ),
    )
  );
}
async function diagnose(path) {
  // Owner and index lookups are read from index.db in the worker. Log analysis
  // reads only the References findings.
  let a = await job("diagnose", {
    path,
    s: {
      time: s.time,
      mods: s.mods,
      findings: s.findings.filter((f) => f.category === "References"),
      gameId: s.gameId || g.id,
      game: g.name,
      version: s.version,
    },
  });
  if (!a.items.length) throw Error("No supported logs found.");
  a.names = names(s.mods.map((_, i) => i));
  Guide.onLog(a);
  d.sessions.unshift(a);
  d.sessions.length = Math.min(10, d.sessions.length);
  session = offset = 0;
  q = "";
  await persist("sessions", "ui", "cases");
  render();
}
async function output(text, ext = "json") {
  let file = await call("export", { text, ext });
  if (file)
    toast("Export saved. " + file, { html: btn("Reveal in folder", "reveal") });
}
let comparing = [],
  inspecting = null;
// A compared file by the mod that ships it (or the game), not by its full path.
function whose(path) {
  if (s.vanilla && path.startsWith(s.vanilla + "/"))
    return "Game files · " + path.slice(s.vanilla.length + 1);
  let m = s.mods
    .filter((x) => x.path && path.startsWith(x.path))
    .sort((a, b) => b.path.length - a.path.length)[0];
  return m ? m.name + " · " + path.slice(m.path.length + 1) : path;
}
function inspect(i) {
  let f = s.findings[i];
  inspecting = i;

  comparing = [
    ...new Set(
      (f.details || []).flatMap((x) => {
        if (
          typeof x?.file !== "string" ||
          x.file.includes("!") ||
          x.file.includes("\x00") ||
          x.file.split(/[\\/]/).includes("..")
        )
          return [];
        if (f.category === "Files") return [x.file];
        return s.mods[x.i] && !/^(?:[a-z]:|[\\/])/i.test(x.file)
          ? [s.mods[x.i].path + "/" + x.file]
          : [];
      }),
    ),
  ];
  if (
    f.category === "Files" &&
    s.vanilla &&
    f.file &&
    !f.file.split(/[\\/]/).includes("..")
  )
    comparing.push(s.vanilla + "/" + f.file);
  const info = (title, t) =>
    t ? "<h3>" + title + "</h3><p>" + esc(t) + "</p>" : "";
  modal(
    f.title,
    row(
      '<span class="' +
        esc(f.severity) +
        '">' +
        esc(medium(f.severity)) +
        "</span>",
      esc(confidence(f.strength)) + " confidence",
      esc(f.scope || "Scope unknown"),
      esc(ruleLabel(f)),
    ) +
      info("Why this matters", f.explanation) +
      info("Predicted effect", f.consequence) +
      info("Next step", f.action) +
      info(
        "Before making changes",
        // Scans before Phase 6 stored this on every finding (core/evidence.js RISK).
        f.risk ||
          "Changing providers or order may invalidate a save. Verify the same scenario in a duplicate playset with a copied save.",
      ) +
      table(
        ["Mod", "Position", "Activation"],
        f.ids
          .map((i) => {
            let m = s.mods[i];
            return tr([
              esc(m.name),
              esc(m.pos),
              m.enabled == null
                ? "Unknown"
                : m.enabled
                  ? "Enabled"
                  : "Disabled",
            ]);
          })
          .join(""),
      ) +
      (f.file ? "<p>" + esc(f.shown || f.file) + "</p>" : "") +
      (comparing.length >= 2
        ? "<p>Compare loose text providers up to 256 KiB. The base file may be absent.</p>" +
          row(
            select("left", comparing.map(whose), 0),
            select("right", comparing.map(whose), 1),
            btn("Compare text", "diff"),
          )
        : "") +
      row(
        "Your label",
        select("label", labels, status(f)),
        btn("Save label", "label", i),
      ) +
      // Filled when opened: the largest finding took half a second to print.
      `<details data-lazy="finding" data-i="${i}"><summary>Technical evidence</summary></details>`,
  );
}
document.addEventListener(
  "toggle",
  (e) => {
    const x = e.target;
    if (x.dataset?.lazy !== "finding" || !x.open || x.dataset.filled) return;
    x.dataset.filled = "1";
    x.insertAdjacentHTML("beforeend", pre(s.findings[+x.dataset.i]));
  },
  true,
);
function showMods(ids) {
  modal(
    "Mod inspector",
    ids
      .map((i) =>
        panel(
          s.mods[i].name,
          pre({ ...s.mods[i], dependants: names(s.mods[i].dependants) }) +
            s.findings
              .filter((x) => x.ids.includes(i))
              .slice(0, 80)
              .map((f) => finding(f))
              .join(""),
        ),
      )
      .join("") || "Select mods first.",
  );
}
function checked(cls) {
  return [...document.querySelectorAll(cls)].flatMap((x, i) =>
    x.checked ? [i] : [],
  );
}
function val(id) {
  return $("#" + id).value.trim();
}
function editProfile(x, i) {
  modal(
    "Profile details",
    row(
      input("rename", "Name", x.name),
      input("saveName", "Associated save", x.saveName),
    ) +
      '<textarea id="notes" placeholder="Notes and groups">' +
      esc(x.notes || "") +
      "</textarea>" +
      btn("Save", "editSave", i),
  );
}

let proposedOrder;
function previewList(t) {
  if (t.length > 1048576) throw Error("List exceeds 1 MiB.");
  const norm = (x) => String(x).trim().replaceAll("\\", "/").toLowerCase();
  const ids = new Map(),
    aliases = new Map(),
    issues = [],
    seen = new Set();
  function index(map, k, i) {
    if (!k) return;
    const key = norm(k);
    if (!map.has(key)) map.set(key, new Set());
    map.get(key).add(i);
  }
  s.mods.forEach((m, i) => {
    for (let id of [m.id, m.workshop, m.path]) index(ids, id, i);
    for (let alias of m.alias) index(aliases, alias, i);
  });
  let lines = t
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter((x) => x && !x.startsWith("#"));
  if (!lines.length || lines.length > 20000)
    throw Error("Choose a list with 1 to 20,000 entries.");
  proposedOrder = [];
  lines.forEach((line, i) => {
    let key = norm(
      g.id === "268500" && line.includes("\t") ? line.split("\t")[1] : line,
    );
    let matches = ids.get(key) || aliases.get(key);
    let idx = matches?.values().next().value;
    let problem = !matches
      ? "Unknown"
      : matches.size > 1
        ? "Ambiguous"
        : s.mods[idx].missing
          ? "Missing"
          : seen.has(idx)
            ? "Repeated"
            : null;
    if (problem)
      issues.push("Line " + (i + 1) + " · " + problem + " · " + line);
    else {
      proposedOrder.push(idx);
      seen.add(idx);
    }
  });
  if (issues.length)
    return modal(
      "Resolve these entries before importing",
      "<p>No changes made. Use an unambiguous Workshop ID, package ID or full path for each installed mod.</p>" +
        pre(issues.slice(0, 200).join("\n")),
    );
  return modal(
    "Preview imported checklist",
    "<p>Enable these " +
      proposedOrder.length +
      " mods in file order. Unlisted mods will be off. Your launcher stays unchanged.</p>" +
      table(
        ["Position", "Mod", "ID", "Current"],
        proposedOrder
          .map((idx, k) =>
            tr([
              k + 1,
              esc(s.mods[idx].name),
              esc(s.mods[idx].id),
              esc(s.mods[idx].pos),
            ]),
          )
          .join(""),
      ) +
      btn("Confirm & rescan", "confirmList", "", "primary"),
  );
}
function rememberChecklist() {
  d.before = { order: g.order, pins: g.pins, active: d.active };
}
async function action(a, i) {
  if (a === "cancel") return call("cancel");
  if (a === "close") return dlg.close();
  if (a === "dismiss") return (foot.hidden = true);
  if (a === "copy") return copyDetails();
  if (a === "reveal") return call("reveal");
  if (starting) await starting;
  if (busy) return;
  if (a.startsWith("guide-")) return Guide.act(a.slice(6), i);
  if (a.startsWith("optimise-")) return Optimise.act(a.slice(9), i);
  if (a.startsWith("patch-")) return Patch.act(a.slice(6), i);
  if (a.startsWith("ml-")) return ModLists.act(a.slice(3), i);
  if (a.startsWith("lean-")) return Lean.act(a.slice(5), i);
  if (a.startsWith("launch-")) return Launch.act(a.slice(7), i);
  if (a.startsWith("community-")) return Community.act(a.slice(10), i);
  if (a.startsWith("tiger-")) return Tiger.act(a.slice(6), i);
  if (a.startsWith("workshop-")) return Workshop.act(a.slice(9), i);
  let x = d?.profiles[i],
    l = d?.lab;
  switch (a) {
    case "nav":
      return go(i);
    case "choose":
      await choose(i);
      return go(0);
    case "setup-pick":
      setupPick = i;
      await choose(i);
      return render();
    case "setup-skip":
      state.setup = true;
      await storage("settings", state);
      return go(0);
    case "setup-again":
      state.setup = false;
      setupPick = g ? state.selected : null;
      return render();
    case "safety":
      return modal(
        "Testing safely",
        "<p>ModScope never changes your mods, game or launcher files. Any change you make based on its results happens in your launcher or mod manager, and the experimental Patch Builder only writes a new patch folder where you choose. Protect your setup first.</p><ul>" +
          [
            "Duplicate your launcher playset or profile and test in the copy. Leave the original intact.",
            "Use copies of your saves, with cloud sync isolated. Removing content can invalidate a save.",
            "Count a trial as a failure only when the same symptom appears.",
            "Findings, log matches and recent changes point to places to look. They do not prove a cause, and a clean scan does not prove stability.",
            "A mod named in a log may be a victim of another mod's problem. Retest suspects and controls before removing anything.",
          ]
            .map((x) => "<li>" + esc(x) + "</li>")
            .join("") +
          "</ul>",
      );
    case "launch":
      return call("launch", g.id);
    case "library": {
      let path = await pick();
      if (!path) return;
      state.roots.push(path);
    }
    case "discover":
      await discover();
      break;
    case "manual": {
      let dir = await pick();
      if (!dir) return;
      d.temp = dir;
      return modal(
        "Add game",
        row(
          input("title", "Game name", dir.split(/[\\/]/).pop()),
          input("appid", "Steam App ID (optional)"),
          btn("Add", "add"),
        ),
      );
    }
    case "add": {
      let id = val("appid");
      if (id && !/^\d+$/.test(id)) throw Error("Enter a numeric Steam ID.");
      state.games.push({
        dir: d.temp,
        name: val("title") || "Manual game",
        id,
      });
      delete d.temp;
      dlg.close();
      await choose(state.games.length - 1);
      if (!state.setup) setupPick = state.selected;
      return go(0);
    }
    case "extra": {
      let path = await pick();
      if (!path) return;
      (state.games[i].extra ??= []).push(path);
      await choose(i);
      await persist();
      return go(0);
    }
    case "config":
    case "user":
    case "logs": {
      let path = a === "config" ? await file() : await pick();
      if (!path) return;
      if (a === "logs") (g.logs ??= []).push(path);
      else g[a] = path;
      break;
    }
    case "reset":
      rememberChecklist();
      d.active = null;
      for (let k of ["extra", "user", "config", "logs", "pins", "order"])
        delete g[k];
      break;
    case "apply": {
      // An out-of-range limit is corrected in the box and shown, not applied
      // silently: the user presses Apply again to rescan with it.
      const typed = Number(val("limit")),
        limit = Math.min(4096, Math.max(16, Math.round(typed) || 1024));
      if (typed && typed !== limit) {
        $("#limit").value = limit;
        return toast(
          "Text limit must be 16–4096 KiB. It is now " +
            limit +
            " KiB; press Apply again to rescan.",
        );
      }
      g.version = val("version");
      g.limit = limit;
      // War of the Chosen is detected; a changed box becomes the user's choice.
      if ($("#wotc") && $("#wotc").checked !== !!(s?.wotc ?? g.wotc)) {
        g.wotc = $("#wotc").checked;
        g.wotcManual = true;
      }
      return scan();
    }
    case "envreport":
      return output(JSON.stringify(await job("envreport"), null, 2), "json");
    case "readRules": {
      let t = await call("import");
      if (t) $("#rules").value = t;
      return;
    }
    case "exportRules":
      return output(JSON.stringify(g.rules || [], null, 2));
    case "rules":
      g.rules = await job("rules", { path: val("rules") });
      return scan();
    case "scan":
    case "full":
      return scan(a === "full");
    case "prev":
      offset = Math.max(0, offset - 80);
      return render();
    case "next":
      offset += 80;
      return render();
    case "sort":
      reverse = sort === i ? !reverse : false;
      sort = i;
      return render();
    case "mod":
      return showMods([i]);
    case "multi":
      return showMods([...selected]);
    case "finding":
      return inspect(i);

    case "label":
      (d.reviews ??= {})[s.findings[i].id] = Number(val("label"));
      dlg.close();
      break;
    case "symptom":
      d.symptom = val("symptom");
      if (!d.symptom) throw Error("Enter a symptom to review.");
      break;
    case "graph":
      return network(s);
    case "pairs": {
      let pairs = new Map();
      for (let f of s.findings)
        for (let [k, u] of f.ids.slice(0, 40).entries())
          for (let v of f.ids.slice(0, k)) {
            let key = names([v, u]).sort().join(" ↔ ");
            pairs.set(key, (pairs.get(key) || 0) + 1);
          }
      return modal(
        "Shared findings per pair",
        table(
          ["Pair", "Shared findings"],
          [...pairs]
            .sort((a, b) => b[1] - a[1])
            .slice(0, 300)
            .map(([k, n]) => tr([esc(k), n.toLocaleString()]))
            .join(""),
        ),
      );
    }
    case "diff": {
      let left = comparing[val("left")],
        right = comparing[val("right")],
        r = await call("compare", [left, right]);
      // Name the two sides by mod in the unified diff headers.
      r.diff = r.diff
        .replace(/^--- Left/m, "--- " + whose(left))
        .replace(/^\+\+\+ Right/m, "+++ " + whose(right));
      let lines = (t) =>
        pre(
          t
            .split("\n")
            .map((x, i) => i + 1 + "  " + x)
            .join("\n"),
        );
      return modal(
        "Text comparison",
        (inspecting != null
          ? row(btn("Back to evidence", "finding", inspecting))
          : "") +
          '<div class="split"><div><h3>' +
          esc(whose(left)) +
          "</h3>" +
          lines(r.a) +
          "</div><div><h3>" +
          esc(whose(right)) +
          "</h3>" +
          lines(r.b) +
          "</div></div>" +
          "<pre>" +
          r.diff
            .split("\n")
            .map(
              (x) =>
                '<span class="' +
                (x.startsWith("+") ? "good" : x.startsWith("-") ? "bad" : "") +
                '">' +
                esc(x) +
                "</span>",
            )
            .join("\n") +
          "</pre>",
      );
    }

    case "loadList":
      return modal(
        "Import enabled mods",
        "<p>Choose a plain text file with one Workshop ID, package ID, full installation path or unique mod name per line. The first entry loads first. Lines beginning with # are skipped.</p>" +
          (g.id === "268500"
            ? "<p>Tab-separated AML exports use the second field. Verify actual order before testing.</p>"
            : "") +
          btn("Choose text file", "readList"),
      );
    case "readList": {
      let t = await call("import");
      if (t == null) return;
      return previewList(t);
    }
    case "confirmList":
      rememberChecklist();
      g.order = proposedOrder.map((i) => s.mods[i].path);
      d.active = null;
      dlg.close();
      return scan();
    case "undoList":
      return modal(
        "Restore previous checklist?",
        (d.before.order
          ? pre(d.before.order)
          : "Return to automatic activation detection.") +
          btn("Restore & rescan", "undoYes"),
      );
    case "undoYes": {
      let { order, pins, active } = d.before;
      rememberChecklist();
      g.order = order;
      g.pins = pins;
      d.active = active;
      dlg.close();
      return scan();
    }
    case "all":
    case "none":
      document
        .querySelectorAll(".on")
        .forEach((x, i) => (x.checked = a === "all" && !s.mods[i].missing));
      return;
    case "enabled": {
      if (checked(".on").some((i) => s.mods[i].missing))
        throw Error("Uncheck missing folders before saving.");
      let positions = [...document.querySelectorAll(".position")].map(
        (x) => +x.value,
      );
      if (
        checked(".on").some(
          (i) => !Number.isInteger(positions[i]) || positions[i] < 1,
        )
      )
        throw Error("Enter whole positive positions.");
      rememberChecklist();
      g.order = checked(".on")
        .sort((a, b) => positions[a] - positions[b])
        .map((i) => s.mods[i].path);
      g.pins = checked(".pin").map((i) => s.mods[i].path);
      d.active = null;
      return scan();
    }

    case "suggest": {
      let result = s.order.result;
      const reasons = s.order.preview?.length
        ? changeList(s.order.preview)
        : "";
      return modal(
        "Suggested order preview",
        "<p>Uses your last scan. Save edits and rescan before comparing. This preview leaves your launcher untouched.</p>" +
          reasons +
          (result
            ? table(
                ["Current", "Proposed", "Mod", "Requires"],
                result
                  .filter((idx) => s.mods[idx].enabled)
                  .map((idx, n) => {
                    const m = s.mods[idx];
                    return tr([
                      esc(m.pos),
                      n + 1,
                      esc(m.name),
                      join(m.requires),
                    ]);
                  })
                  .join(""),
              )
            : "Unable to satisfy all constraints. Review the listed dependency edges and pins."),
      );
    }
    case "start":
      d.lab = createLab(
        s,
        modes[val("mode")],
        val("objective") || "Reproduce the reported crash",
        known(),
        diag()?.rank.map((x) => s.mods.findIndex((m) => m.name === x.name)),
        [...document.querySelectorAll(".essential:checked")].map((x) =>
          Number(x.value),
        ),
      );
      break;
    case "pause":
      l.paused = !l.paused;
      break;
    case "end":
      l.done = "Cancelled. Return to your original launcher profile.";
      break;
    case "archiveLab":
      (d.trials ??= []).unshift(l);
      delete d.lab;
      break;
    case "answer":
      if (!$("#manualCheck").checked)
        throw Error("Confirm the actual launcher configuration first.");
      answer(
        l,
        [
          "Pass",
          "Fail",
          "Inconclusive",
          "Timed out",
          "Invalid configuration",
          "Cancelled",
        ][i],
        val("note"),
      );
      l.history.at(-1).verification = "Manually confirmed";
      break;
    case "original":
      return modal(
        "Original launcher checklist",
        pre(l.original.map((i) => l.names[i])),
      );
    case "log":
    case "logdir": {
      let path = a === "log" ? await file() : await pick();
      if (path) return diagnose([path]);
      return;
    }
    case "recent":
      detected = await call("logs-list", { path: s.logs });
      if (!detected.length) toast("No logs found. Add a folder in Settings.");
      return render();
    case "watch":
      if (watcher) {
        clearInterval(watcher);
        watcher = null;
      } else {
        if (!s.logs.length) throw Error("Add a log folder and rescan first.");
        watcher = setInterval(async () => {
          if (dlg.open) return;
          try {
            // A direct read-only call, not a job: it never blocks or hides
            // anything, and never makes a running flow fail.
            let items = await call("logs-list", { path: s.logs });
            if (JSON.stringify(items) !== JSON.stringify(detected)) {
              detected = items;
              if (page === 6) render();
              if (foot.hidden || foot.className !== "sticky")
                toast(
                  "Diagnostic files changed. Review in Diagnose › Crashes.",
                );
            }
          } catch (e) {
            error(e);
          }
        }, 5000);
      }
      return render();
    case "detected": {
      // A crash folder's exception.txt is analysed with the file chosen from it.
      let file = detected[val("detected")].file,
        dir = file.replace(/[\\/][^\\/]*$/, ""),
        extra = /crash/i.test(dir)
          ? detected
              .map((x) => x.file)
              .filter(
                (x) =>
                  x !== file &&
                  x.replace(/[\\/][^\\/]*$/, "") === dir &&
                  /[\\/]exception\.txt$/i.test(x),
              )
          : [];
      return diagnose([file, ...extra]);
    }
    case "compareLogs": {
      let older = d.sessions[session + 1];
      if (!older) throw Error("No older session.");
      let keys = new Set(older.groups.map((x) => x.key));
      return modal(
        "Compare imports",
        panel(
          "New messages",
          pre(
            diag()
              .groups.filter((x) => !keys.has(x.key))
              .map((x) => x.key),
          ),
        ) +
          panel(
            "Repeated across both imports",
            pre(
              diag()
                .groups.filter((x) => keys.has(x.key))
                .map((x) => x.key),
            ),
          ),
      );
    }
    case "save": {
      let path = await file();
      if (path) {
        const data = await job("save", { path, s: { mods: s.mods } });
        Guide.onSave(data);
        await persist();
        render();
        return modal("Save metadata", pre(data));
      }
      return;
    }
    case "backup": {
      let path = await pick();
      if (!path) return;
      let dir = await job("backup", {
        s: { mods: s.mods.filter((x) => !x.missing) },
        path,
      });
      return modal(
        "Verified file archive",
        esc(dir) +
          "<p>Keep this private. It contains installed mod files. Launcher settings and saves are excluded.</p>",
      );
    }
    case "recover": {
      let source = await pick();
      if (!source) return;
      d.source = source;
      return modal(
        "Recover a trusted local archive",
        "<p>Choose an empty staging location away from games. Files can include executable code. A fresh numbered folder tree will be created. Review folders.json to match names.</p>" +
          btn("Choose destination", "destination"),
      );
    }
    case "destination": {
      let path = await pick();
      if (!path) return;
      dlg.close();
      let dir = await job("restore", { path: [d.source, path] });
      return modal("Recovered and verified files", esc(dir));
    }
    case "capture":
      d.profiles.unshift({
        ...snapshot(s),
        name: val("profile") || "Snapshot " + (d.profiles.length + 1),
        captured: Date.now(),
        id: crypto.randomUUID(),
        game: g.id,
        pins: g.pins,
      });
      d.active = d.profiles[0].id;
      break;
    case "Edit":
      return editProfile(x, i);
    case "editSave":
      Object.assign(x, {
        name: val("rename"),
        notes: val("notes"),
        saveName: val("saveName"),
      });
      dlg.close();
      break;
    case "Working":
      d.profiles.forEach((y) => (y.working = y === x));
      break;
    case "Compare":
      return modal(
        "Changes since " + x.name,
        ((c) => (c.length ? pre(c) : "<p>No changes since this snapshot.</p>"))(
          changes(x, s),
        ),
      );
    case "Duplicate":
      d.profiles.unshift({
        ...x,
        working: false,
        id: crypto.randomUUID(),
        name: x.name + " copy",
      });
      break;
    case "Delete":
      return modal(
        "Delete this metadata snapshot?",
        btn("Confirm deletion", "deleteYes", i),
      );
    case "deleteYes":
      d.profiles.splice(i, 1);
      dlg.close();
      break;
    case "Restore":
      return modal(
        "Restore only the ModScope checklist?",
        pre(changes(s, x)) + btn("Confirm & rescan", "restoreYes", i),
      );
    case "restoreYes":
      if (
        x.mods.some(
          (y) =>
            y.enabled == null ||
            !s.mods.some(
              (z) => z.path === y.path && (!y.enabled || !z.missing),
            ),
        )
      )
        throw Error(
          "Unknown activation or missing original paths. Confirm manually in Load Order.",
        );
      rememberChecklist();
      g.order = x.mods.filter((y) => y.enabled).map((y) => y.path);
      g.pins = x.pins || [];
      d.active = x.id;
      dlg.close();
      return scan();
    case "Export":
      return output(JSON.stringify(x, null, 2));
    case "importProfile": {
      let t = await call("import");
      if (!t) return;
      let y = JSON.parse(t);
      if (
        y.game !== g.id ||
        !Array.isArray(y.mods) ||
        y.mods.length > 50000 ||
        !y.mods.every(
          (m) =>
            m &&
            typeof m.path === "string" &&
            (m.enabled == null || typeof m.enabled === "boolean"),
        ) ||
        (y.issues &&
          (!Array.isArray(y.issues) ||
            y.issues.some((x) => !x || typeof x.key !== "string"))) ||
        (y.pins && !Array.isArray(y.pins))
      )
        throw Error("Invalid profile or wrong game.");
      d.profiles.push({ ...y, working: false, id: crypto.randomUUID() });
      break;
    }
    case "report":
      return output(report(), ["txt", "json", "md", "html", "txt"][fmt]);
  }
  await persist();
  render();
}
function modalNote(message) {
  let p = document.createElement("p");
  p.textContent = message;
  p.className = "note";
  dlg.append(p);
}
function error(e) {
  e = e instanceof Error ? e : new Error(String(e));
  // Electron prefixes IPC failures with "Error invoking remote method 'call': Error: ".
  let message = e.message.replace(
    /^Error invoking remote method '[^']*': (Error: )?/,
    "",
  );
  // Expected outcomes (a choice not made, a file of the wrong kind) are notices,
  // not errors.
  if (
    e.notice ||
    /^(?:Not a plaintext save|Nothing (?:is )?(?:selected|to)|Turn at least one|Choose (?:a|an|at least)|Enter a|Select (?:a|at least)|Two or more|No (?:supported logs|logs) found|Add a)/i.test(
      message,
    )
  )
    return dlg.open ? modalNote(message) : toast(message);
  lastError = [
    "ModScope error " + new Date().toISOString(),
    "Game: " + (g?.name || "none"),
    "Message: " + message,
    e.stack
      ? "\n" +
        e.stack.replace(/Error invoking remote method '[^']*': (Error: )?/g, "")
      : "",
  ].join("\n");
  if (dlg.open) {
    let p = document.createElement("p");
    p.textContent = message;
    p.className = "High";
    dlg.append(p);
  } else
    toast(message, {
      sticky: true,
      html: `<details><summary>Details</summary><small>May include file paths. Review before sharing.</small>${pre(lastError)}</details>`,
    });
}
document.onclick = (e) => {
  let b = e.target.closest("[data-a]");
  if (b) action(b.dataset.a, +b.dataset.i).catch(error);
};
document.onchange = (e) => {
  let t = e.target,
    v = +t.value;
  if (t.dataset.check != null) {
    let i = +t.dataset.check;
    if (t.checked) selected.add(i);
    else selected.delete(i);
    const multi = document.querySelector("[data-a=multi]");
    multi.textContent = "Inspect selected (" + selected.size + ")";
    multi.disabled = !selected.size;
    return;
  }
  if (t.id === "game") {
    if (busy || starting) return render();
    return choose(v)
      .then(() => go(0))
      .catch(error);
  }
  if (
    page === 3 &&
    ["filter", "confidence", "category", "extension", "severity"].includes(t.id)
  )
    controls[t.id] = v;
  else if (t.id === "filter") filter = v;
  else if (t.id === "format") fmt = v;
  else if (t.id === "session") session = v;
  else return;
  offset = 0;
  render();
};
// Search redraws about 150 ms after the last key, not on every key.
let searchTimer;
document.oninput = (e) => {
  if (e.target.id === "search") {
    q = e.target.value;
    offset = 0;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      let box = $("#search"),
        caret = box?.selectionStart ?? q.length;
      render();
      $("#search")?.focus();
      $("#search")?.setSelectionRange(caret, caret);
    }, 150);
  }
};
document.ondragover = (e) => e.preventDefault();
document.ondrop = (e) => {
  e.preventDefault();
  if (!busy && s && page === 6 && e.dataTransfer.files.length)
    diagnose([...e.dataTransfer.files].map(api.path)).catch(error);
};
async function init() {
  db = await new Promise((resolve, reject) => {
    let r = indexedDB.open("modscope", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("data");
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  state = (await storage("settings")) || state;
  if (state.setup == null) {
    // Upgrades from 0.3: anyone who has already scanned a game skips first-run setup.
    state.setup = false;
    for (let x of state.games)
      if ((await readKeys(["scan:" + x.dir, x.dir], true)).some(Boolean))
        state.setup = true;
  }
  if (state.setup && state.games[state.selected]) {
    // Draw from what is stored, then load the scan, then look for games in the
    // background. Clicks made meanwhile wait for that to finish.
    await choose(state.selected, true);
    go(0);
    await loadScan();
    render();
    starting = discover()
      .then(render, error)
      .finally(() => (starting = null));
  } else {
    // First-run setup needs to know which games are installed.
    await discover();
    go(g ? 0 : 1);
  }
}
init().catch(error);
