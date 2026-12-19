// Keeps an installed copy of ModScope up to date from GitHub Releases.
// Each push to main publishes a release (see .github/workflows/release.yml).
// At start-up the installed app asks GitHub for the latest release. When it is
// newer, the user can let ModScope download the installer, check it against the
// release's SHA256SUMS.txt, run it silently and restart into the new version.
// The portable ZIP has no installer, so it only offers to open the release page.
// No scan data is ever sent: the only request is the public release listing.
const fs = require("fs"),
  p = require("path"),
  os = require("os"),
  crypto = require("crypto"),
  semver = require("semver"),
  { spawn } = require("child_process");

const REPO = "Ruairi970/ModScope",
  LATEST = "https://api.github.com/repos/" + REPO + "/releases/latest",
  SETUP = "ModScope-Setup.exe",
  SUMS = "SHA256SUMS.txt";

// Picks what to offer from a GitHub "latest release" response, or null.
function pick(release, current) {
  const version = semver.valid(semver.coerce(release?.tag_name));
  if (!version || release.draft || release.prerelease) return null;
  if (!semver.gt(version, current)) return null;
  const asset = (n) =>
    release.assets?.find((a) => a.name === n)?.browser_download_url;
  return {
    version,
    page: release.html_url,
    setup: asset(SETUP),
    sums: asset(SUMS),
    notes: String(release.body || "").slice(0, 600),
  };
}

// The expected hash of `file` from a SHA256SUMS.txt body.
function expected(sums, file) {
  for (const line of String(sums).split(/\r?\n/)) {
    const m = /^([0-9a-f]{64}) [ *]?(.+)$/i.exec(line.trim());
    if (m && m[2] === file) return m[1].toLowerCase();
  }
  return null;
}

// Earlier update downloads: the installer runs from its temp folder, so a
// folder can only be removed on a later start, once that install has finished.
function clean(tmp = os.tmpdir(), now = Date.now()) {
  let n = 0;
  for (const name of fs.readdirSync(tmp))
    if (name.startsWith("modscope-update-"))
      try {
        const dir = p.join(tmp, name);
        if (now - fs.statSync(dir).mtimeMs < 3600e3) continue;
        fs.rmSync(dir, { recursive: true, force: true });
        n++;
      } catch {}
  return n;
}

// Waits while busy() names a running write (a mod list change or a build),
// so the update never cuts one off half way.
async function idle(
  busy,
  wait = (ms) => new Promise((r) => setTimeout(r, ms)),
) {
  while (busy?.()) await wait(1000);
}

// Installed copies have the uninstaller next to ModScope.exe; portable ones do not.
const installed = (exe) =>
  fs.existsSync(p.join(p.dirname(exe), "Uninstall.exe"));

function start({ app, dialog, shell, net }, getWindow, busy) {
  if (!app.isPackaged || process.platform !== "win32") return;
  if (process.env.MODSCOPE_NO_UPDATE) return;
  try {
    clean();
  } catch {}
  const get = (url) =>
    net.fetch(url, {
      headers: {
        "User-Agent": "ModScope-updater",
        Accept: "application/vnd.github+json",
      },
    });
  let accepted = false;
  async function check() {
    const res = await get(LATEST);
    if (!res.ok) return;
    const offer = pick(await res.json(), app.getVersion());
    if (!offer) return;
    const win = getWindow();
    if (!win || win.isDestroyed()) return;
    const canInstall =
      offer.setup && offer.sums && installed(app.getPath("exe"));
    const { response } = await dialog.showMessageBox(win, {
      type: "info",
      title: "ModScope update",
      message: "ModScope " + offer.version + " is available.",
      detail:
        "You have " +
        app.getVersion() +
        "." +
        (offer.notes ? "\n\n" + offer.notes : "") +
        (canInstall
          ? "\n\nModScope will close, install the update and reopen. Any running scan stops; its last complete results are kept. A mod list change or build that is running finishes first."
          : "\n\nThis is the portable copy, so download the new version from the release page."),
      buttons: [canInstall ? "Update now" : "Open release page", "Later"],
      defaultId: 0,
      cancelId: 1,
    });
    if (response !== 0) return;
    if (!canInstall) return shell.openExternal(offer.page);
    accepted = true;
    const [setup, sums] = await Promise.all([
      get(offer.setup).then((r) => {
        if (!r.ok) throw Error("Download failed (" + r.status + ")");
        return r.arrayBuffer();
      }),
      get(offer.sums).then((r) => {
        if (!r.ok) throw Error("Checksum download failed (" + r.status + ")");
        return r.text();
      }),
    ]);
    const data = Buffer.from(setup),
      hash = crypto.createHash("sha256").update(data).digest("hex");
    if (hash !== expected(sums, SETUP))
      throw Error("The downloaded installer did not match its SHA256 sum.");
    const dir = fs.mkdtempSync(p.join(os.tmpdir(), "modscope-update-")),
      file = p.join(dir, SETUP);
    try {
      fs.writeFileSync(file, data);
    } catch (e) {
      fs.rmSync(dir, { recursive: true, force: true });
      throw e;
    }
    await idle(busy);
    // /S runs silently; /RELAUNCH reopens ModScope when the install finishes.
    spawn(file, ["/S", "/RELAUNCH"], {
      detached: true,
      stdio: "ignore",
    }).unref();
    app.quit();
  }
  setTimeout(
    () =>
      check().catch((e) => {
        const win = getWindow();
        // Stay quiet when offline; speak up only once the user chose to update.
        if (accepted && win && !win.isDestroyed())
          dialog.showMessageBox(win, {
            type: "warning",
            message: "The update was not installed.",
            detail:
              (e?.message || String(e)) +
              "\n\nYou can try again next time ModScope starts.",
          });
      }),
    4000,
  );
}

module.exports = { start, pick, expected, clean, idle };
