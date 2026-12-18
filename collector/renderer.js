const el = (id) => document.getElementById(id),
  say = (x) => (el("status").textContent = x);
function displayIron() {
  el("ironPanel").hidden = !el("game").value.includes(" • 1158310 • ");
  el("ironPath").textContent = "";
}
function invalidate() {
  el("review").hidden = true;
  el("preview").value = "";
  el("approve").checked = false;
  el("export").disabled = true;
}
el("form").oninput = invalidate;
el("approve").onchange = () => (el("export").disabled = !el("approve").checked);
tool.progress((x) => say((x.name || "Scanning") + " • " + x.count));
async function invoke(op) {
  if (op !== "export") invalidate();
  let arg = { index: el("game").selectedIndex };
  for (let x of document.querySelectorAll("input,select"))
    if (x.id !== "game")
      arg[x.id] = x.type === "checkbox" ? x.checked : x.value.trim();
  let controls = document.querySelectorAll(
    "form input,form select,form button",
  );
  controls.forEach((x) => (x.disabled = true));
  el("cancel").hidden = !["collect", "library", "discover"].includes(op);
  say(op === "collect" ? "Indexing local files…" : "Working locally…");
  try {
    const v = await tool.call(op, arg);
    if (op === "reset") {
      el("paths").textContent = "";
      displayIron();
      say("Custom paths cleared.");
    } else if (!v) say("Cancelled.");
    else if (op === "collect") {
      const r = JSON.parse(v);
      const a = r.irony;
      el("ironResult").textContent = a
        ? [
            a.status,
            a.collection &&
              "Collection • " +
                a.collection +
                " (" +
                a.entries.length +
                " entries)",
            a.comparison,
            "Analysis • " + a.source,
            a.notice,
            ...(a.entries || []).map(
              (x) =>
                x.position +
                ". " +
                (x.name || x.descriptor) +
                " · " +
                x.status +
                " · CK3 position " +
                (x.launcherPosition || "—"),
            ),
          ]
            .filter(Boolean)
            .join("\n")
        : "";
      el("preview").value = v;
      el("review").hidden = false;
      el("review").scrollIntoView();
      say(
        r.files +
          " files • " +
          r.scanMs +
          " ms • " +
          r.warnings.length +
          " warnings • Review before exporting.",
      );
    } else if (op === "export") say("Saved • " + v);
    else if (v.games) {
      el("paths").textContent = "";
      displayIron();
      el("game").replaceChildren(...v.games.map((g) => new Option(g)));
      displayIron();
      say(
        (v.games.length
          ? v.games.length + " installations found."
          : "Select the Steam directory or a folder containing steamapps.") +
          " " +
          v.errors.slice(0, 2).join(" "),
      );
    } else {
      if (op === "ironyFile") el("ironPath").textContent = v;
      el("paths").textContent += op + " • " + v + "\n";
      say("Using latest selection for " + op);
    }
  } catch (e) {
    say(e.message);
  } finally {
    controls.forEach((x) => (x.disabled = false));
    el("cancel").hidden = true;
  }
}
el("form").onsubmit = (e) => {
  e.preventDefault();
  invoke("collect");
};
el("game").onchange = () => {
  el("version").value = "";
  el("wotc").checked = false;
  invoke("reset");
};
for (const id of [
  "library",
  "discover",
  "user",
  "extra",
  "log",
  "report",
  "ironyFile",
  "reset",
  "export",
])
  el(id).onclick = () => invoke(id);
el("cancel").onclick = () => tool.call("cancel");
el("messages").onchange = () => {
  if (el("messages").checked) el("logs").checked = true;
};
el("logs").onchange = () => {
  if (!el("logs").checked) el("messages").checked = false;
};
invoke("discover");
