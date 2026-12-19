const { j, lower, list, read, optional, kv } = require("./discovery"),
  { xml, ini, script, many } = require("./formats"),
  fs = require("fs"),
  p = require("path"),
  os = require("os");
const semver = require("semver"),
  { resolveUserDir } = require("./userdir");
// Each game's folders, activation file and formats are data in core/games/.
const registry = require("./games"),
  specs = registry.games;
// XCOM 2: War of the Chosen unless the user chose otherwise in Settings. The
// expansion is assumed when its game folder exists, or when only its user
// folder exists.
function wotcOf(g, sub = "My Games/XCOM2", home = os.homedir()) {
  if (g.wotcManual || g.wotc === true) return !!g.wotc;
  if (!g.dir) return false;
  if (fs.existsSync(j(g.dir, "XCom2-WarOfTheChosen/XComGame"))) return true;
  try {
    return (
      resolveUserDir(g, "My Games/XCOM2 War of the Chosen", { home }).found &&
      !resolveUserDir(g, sub, { home }).found
    );
  } catch {
    return false;
  }
}
function adapter(g) {
  const def = registry.get(g.id);
  let title = def?.title || "Generic",
    coverage =
      def?.coverage || "File fingerprints and structured key comparison only";
  let home = os.homedir(),
    local = process.env.LOCALAPPDATA || j(home, "AppData/Local"),
    probed = null;
  // g.docs is the real Documents folder from the desktop shell (it follows OneDrive
  // redirection). Candidate folders are probed and the winner is reported to the UI.
  const probe = (s) => (probed = resolveUserDir(g, s, { home }));
  const fill = (t) => registry.expand(t, { game: g.dir, user, home, local });
  let fixed = def?.userPath
    ? registry.expand(def.userPath[process.platform] || def.userPath.default, {
        home,
        local,
      })
    : "";
  let user = g.user || fixed || (def?.userDir ? probe(def.userDir).dir : "");
  let version = g.version,
    wotc,
    dirs = def ? def.mods.map(fill).filter(Boolean) : [j(g.dir, "mods")],
    configs = [],
    logs = [],
    vanilla = g.dir;
  if (user)
    logs = ["logs", "crashes", "Logs", "Crashes", "log", "XComGame/Logs"]
      .map((x) => j(user, x))
      .filter(fs.existsSync);
  if (def?.logs) logs = def.logs.map(fill).filter(Boolean);
  if (def?.vanilla) {
    const options = def.vanilla.map(fill).filter(Boolean);
    vanilla = options.find((x) => fs.existsSync(x)) || options[0] || g.dir;
  }
  const act = def?.activation;
  if (act?.file && (!act.onlyChosenUser || g.user)) {
    const f = fill(act.file);
    if (f) configs = [f];
  }
  if (!version && def?.version) version = readVersion(def.version, fill);
  // XCOM 2 War of the Chosen keeps its mods and settings in separate folders.
  if (act?.format === "xcom-modoptions") {
    wotc = wotcOf(g, def.userDir, home);
    if (wotc) {
      dirs = [j(g.dir, "XCom2-WarOfTheChosen/XComGame/Mods")];
      if (!g.user) user = probe("My Games/XCOM2 War of the Chosen").dir;
      configs = [j(user, "XComGame/Config/XComModOptions.ini")];
      logs = [j(user, "XComGame/Logs")];
    }
  }
  if (g.config) configs = [g.config];

  if (typeof version !== "string") version = undefined;
  let capabilities = {
    Analysis: coverage,
    Activation: g.order
      ? "Manual checklist"
      : configs.length
        ? configs
            .filter(fs.existsSync)
            .map((f) => p.basename(f))
            .join(", ") || "No configuration detected"
        : "Manual checklist only",
    Precedence: def?.precedence || "Engine precedence unknown",
    Limits: "No runtime verification or subscription data",
  };
  const ctx = { ...g, def, version };
  return {
    title,
    def,
    family: def?.family || "",
    version,
    ...(wotc != null && { wotc }),
    capabilities,
    coverage,
    dirs: [...new Set([...dirs, ...(g.extra || [])])],
    configs,
    logs: [...logs, ...(g.logs || [])].filter(fs.existsSync),
    user,
    userDir:
      probed && probed.dir === user
        ? {
            path: user,
            found: probed.found,
            source: probed.source,
            candidates: probed.candidates,
          }
        : {
            path: user,
            found: !!user && fs.existsSync(user),
            source: g.user ? "Chosen by you" : user ? "Default location" : "",
            candidates: [],
          },
    vanilla,
    metadata: (m) => meta(ctx, m),
    order: () => order(ctx, configs[0], user),
  };
}
// The installed game version from the file the game definition names.
function readVersion(v, fill) {
  const files = [v.file, ...(v.alternatives || [])].map(fill).filter(Boolean);
  for (const file of files)
    try {
      switch (v.format) {
        case "paradox-launcher-settings": {
          // The launcher's own settings carry the installed game version,
          // for example rawVersion "1.19.0.6".
          const t = optional(file);
          if (!t) continue;
          const s = JSON.parse(t.replace(/^\uFEFF/, "") || "{}");
          const found = (s.rawVersion || s.version || "").match(
            /^\d+(?:\.\d+){1,3}/,
          )?.[0];
          if (found) return found;
          break;
        }
        case "rimworld-version": {
          const found = optional(file).match(/^\s*(\d+\.\d+(?:\.\d+)?)/)?.[1];
          if (found) return found;
          break;
        }
        case "bannerlord-version":
          if (fs.existsSync(file))
            return xml(read(file)).Version.Singleplayer["@Value"];
          break;
      }
    } catch {}
  return undefined;
}
function parseGem(t) {
  // Text-only GEM groups, e.g. {mod {name "X"} {require "mod_123"}}
  let groups = [],
    stack = [groups],
    tokens = 0;
  for (let m of t.matchAll(
    /\/\/[^\n]*|;[^\n]*|"(?:\\.|[^"\\])*"|[{}"]|[^\s{}"]+/g,
  )) {
    let token = m[0],
      top = stack.at(-1);
    if (++tokens > 100000 || stack.length > 64)
      throw Error("GEM nesting or token limit");
    if (token.startsWith("//") || token.startsWith(";")) continue;
    if (token === "{") {
      let node = [];
      top.push(node);
      stack.push(node);
    } else if (token === "}") {
      if (stack.length === 1) throw Error("Unexpected GEM brace");
      stack.pop();
    } else if (token === '"') throw Error("Unclosed GEM quote");
    else
      top.push(
        token.startsWith('"') ? token.slice(1, -1).replace(/\\"/g, '"') : token,
      );
  }
  if (stack.length !== 1) throw Error("Unclosed GEM group");
  return groups;
}
function clean(x) {
  return typeof x === "string"
    ? x.trim()
    : typeof x?.["#text"] === "string"
      ? x["#text"].trim()
      : "";
}
function strings(xs) {
  return [...new Set(xs.map(clean).filter(Boolean))];
}
function order(g, f, user) {
  if (Array.isArray(g.order)) return g.order;
  if (!f || !fs.existsSync(f)) return null;
  let t = read(f),
    def = g.def || registry.get(g.id);
  switch (def?.activation?.format) {
    case "paradox-dlc-load":
      return JSON.parse(t.replace(/^\uFEFF/, "")).enabled_mods?.map((x) =>
        lower(x).split("/").pop(),
      );
    case "paradox-content-load":
      return contentLoad(t);
    case "xcom-modoptions": {
      if (!/\bActiveMods\s*=/i.test(t)) {
        let aml = require("./xcom").parseAML(t);
        if (aml) return aml;
      }
      let active = [],
        found = false;
      for (let x of ini(t)) {
        if (lower(x.k) !== "activemods") continue;
        found = true;
        if (x.op === "!") active = [];
        else if (x.op === "-")
          active = active.filter((id) => lower(id) !== lower(x.v));
        else if (x.v && !active.includes(x.v)) active.push(x.v);
      }
      return found ? active : null;
    }
    case "gem-options": {
      let mods = parseGem(t)
        .find((x) => x[0] === "options")
        ?.find((x) => x[0] === "mods");
      return mods
        ? strings(mods.slice(1)).map((x) => x.replace(/:\d+$/, ""))
        : null;
    }
    case "zomboid-server-ini": {
      let mods = ini(t).find((x) => lower(x.k) === "mods");
      return mods
        ? strings(mods.v.split(";")).map((x) => x.replace(/^\\/, ""))
        : null;
    }
    case "bannerlord-launcherdata": {
      let root = xml(t).UserData?.SingleplayerData?.ModDatas;
      if (root == null) return null;
      let rows = many(root.UserModData);
      if (
        rows.some(
          (x) => !clean(x.Id) || !/^(true|false)$/i.test(clean(x.IsSelected)),
        )
      )
        throw Error("Invalid LauncherData");
      return rows
        .filter((x) => lower(x.IsSelected) === "true")
        .map((x) => x.Id);
    }
    case "rimworld-modsconfig": {
      let active = xml(t).ModsConfigData?.activeMods;
      return active == null ? null : strings(many(active.li));
    }
    case "plugins-txt": {
      if (
        (def.activation.testFileInis || []).some((file) =>
          /^\s*sTestFile\d*\s*=\s*\S+/im.test(optional(j(user, file))),
        )
      )
        throw Error(
          "Fallout4 INI test files override plugins.txt. Confirm activation manually.",
        );
      let implicit = [...(def.implicitPlugins || [])];
      if (def.creationClub)
        implicit.push(
          ...optional(registry.expand(def.creationClub, { game: g.dir })).split(
            /\r?\n/,
          ),
        );
      let names = new Set(list(j(g.dir, "Data")).map((x) => lower(x.name)));
      let rows = t
        .split(/\r?\n/)
        .map((x) => x.trim())
        .filter((x) => /^\*.*\.es[mpl]$/i.test(x))
        .map((x) => x.slice(1).trim());
      return [
        ...new Set(
          [...implicit.filter((x) => names.has(lower(x))), ...rows].map(lower),
        ),
      ];
    }
    default:
      return null;
  }
}
// Victoria 3 and Europa Universalis V: the launcher writes the enabled mods to
// content_load.json. Its layout is not documented, so entries are read
// leniently: every "path" in an enabledMods list (or a plain string there), in
// order. Matching is by the mod's folder (inventory()).
const contentKey = (x) => lower(p.normalize(String(x)).replace(/[\\/]+$/, ""));
function contentLoad(t) {
  let obj = JSON.parse(t.replace(/^\uFEFF/, ""));
  let list = obj?.enabledMods ?? obj?.enabled_mods;
  if (!Array.isArray(list)) return null;
  return list
    .map((x) => (typeof x === "string" ? x : x?.path))
    .filter((x) => typeof x === "string" && x)
    .map(contentKey);
}
function meta(g, m) {
  const format = (g.def || registry.get(g.id))?.metadata;
  let d = m.path,
    find = (re) => list(d).find((x) => x.isFile() && re.test(x.name))?.name;
  if (format === "paradox-metadata-json") {
    let file = j(d, ".metadata", "metadata.json");
    if (!fs.existsSync(file)) return;
    let a = JSON.parse(read(file).replace(/^\uFEFF/, ""));
    m.metadataState = "Parsed";
    m.name = typeof a.name === "string" && a.name ? a.name : m.name;
    m.id = m.workshop || (typeof a.id === "string" && a.id) || m.name;
    if (typeof a.id === "string" && a.id) m.publishedId ??= a.id;
    m.version = typeof a.version === "string" ? a.version : undefined;
    m.supported =
      typeof a.supported_game_version === "string"
        ? a.supported_game_version
        : undefined;
    m.replace = many(a.game_custom_data?.replace_paths)
      .filter((x) => typeof x === "string")
      .map((x) => lower(x).replace(/\/$/, ""));
  }
  if (format === "paradox-descriptor") {
    let f = find(/^descriptor\.mod$/i);
    if (!f && !m.external) return;
    m.metadataState = "Parsed";
    let a = script(read(f ? j(d, f) : m.external)),
      val = (k) => a.find((x) => x.k === k)?.v;
    m.name = val("name") || m.name;
    m.id = val("remote_file_id") || m.workshop || m.name;
    m.version = val("version");
    m.supported = val("supported_version");
    m.requires = many(val("dependencies"))
      .map((x) => x.v)
      .filter(Boolean);
    m.replace = a
      .filter((x) => x.k === "replace_path")
      .map((x) => lower(x.v).replace(/\/$/, ""));
  }
  if (format === "xcommod") {
    let f = find(/\.xcommod$/i);
    if (!f) return require("./xcom").metadata(g, m);
    m.metadataState = "Parsed";
    let rows = ini(read(j(d, f))),
      get = (k) => rows.find((x) => lower(x.k) === k)?.v;
    m.id = p.parse(f).name;
    m.name = get("title") || m.id;
    m.description = get("description");
    m.author = get("author");
    m.version = get("version");
    m.requires = rows
      .filter((x) => /^(requiredmods?|requireddlcs?)$/i.test(x.k))
      .flatMap((x) => x.v.split(",").map((s) => s.trim()));
  }
  if (format === "xcommod") require("./xcom").metadata(g, m);
  if (format === "gem-modinfo" && find(/^mod\.info$/i)) {
    let rows = parseGem(read(j(d, find(/^mod\.info$/i))));
    rows = rows.find((x) => x[0] === "mod")?.slice(1) || rows;
    let vals = (k) =>
      strings(rows.filter((x) => lower(x[0]) === k).flatMap((x) => x.slice(1)));
    if (!vals("name").length) throw Error("Missing GEM mod name");
    m.metadataState = "Parsed";
    m.name = vals("name")[0];
    m.description = vals("desc")[0];
    m.minGameVersion = vals("mingameversion")[0];
    m.maxGameVersion = vals("maxgameversion")[0];
    m.supported = [m.minGameVersion, m.maxGameVersion]
      .filter(Boolean)
      .join(" – ");
    m.requires = vals("require").map((x) => x.replace(/^mod_(\d+)$/i, "$1"));
  }
  if (format === "zomboid-modinfo") {
    let choices = list(d)
      .filter(
        (x) =>
          x.isDirectory() &&
          /^\d+(?:\.\d+){0,2}$/.test(x.name) &&
          fs.existsSync(j(d, x.name, "mod.info")),
      )
      .map((x) => x.name)
      .sort((a, b) =>
        semver.rcompare(
          semver.coerce(a) || "0.0.0",
          semver.coerce(b) || "0.0.0",
        ),
      );
    let current = semver.coerce(g.version || "");
    let chosen = current
      ? choices.find(
          (k) => semver.coerce(k) && semver.lte(semver.coerce(k), current),
        )
      : choices.length === 1 && !fs.existsSync(j(d, "mod.info"))
        ? choices[0]
        : null;
    let folder =
      chosen ||
      (fs.existsSync(j(d, "mod.info"))
        ? ""
        : list(d).some((x) => x.name === "common" && x.isDirectory())
          ? "common"
          : "");
    if (choices.length) m.versionFolders = choices;
    if (!current && choices.length > 1) {
      m.metadataNote =
        "Select a game version to resolve multiple mod.info files";
      return;
    }
    let file = j(d, folder, "mod.info");
    if (!fs.existsSync(file)) return;
    for (let x of ini(read(file))) {
      let k = lower(x.k);
      let mapped = {
        require: "requires",
        incompatible: "incompatible",
        loadmodbefore: "before",
        loadmodafter: "after",
      };
      if (Object.hasOwn(mapped, k))
        m[mapped[k]].push(...strings(x.v.split(",")));
      else if (
        [
          "name",
          "id",
          "description",
          "version",
          "author",
          "versionmin",
          "versionmax",
        ].includes(k)
      )
        m[k] = x.v;
    }
    m.metadataState = "Parsed";
    m.metadataFolder = folder || ".";
  }
  if (
    format === "rimworld-about" &&
    list(d).some((x) => x.isDirectory() && x.name === "About") &&
    fs.existsSync(j(d, "About/About.xml"))
  ) {
    let a = xml(read(j(d, "About/About.xml"))).ModMetaData;
    if (!clean(a?.packageId)) throw Error("No packageId in About.xml");
    m.metadataState = "Parsed";
    m.name = clean(a.name) || m.name;
    m.id = clean(a.packageId);
    m.version = clean(a.modVersion);
    m.author = clean(a.author) || strings(many(a.authors?.li)).join(", ");
    m.description = clean(a.description);
    m.supported = strings(many(a.supportedVersions?.li)).join(", ");
    let minor = g.version?.match(/^\d+\.\d+/)?.[0];
    function rows(k) {
      return many((a[k + "ByVersion"]?.["v" + minor] ?? a[k])?.li);
    }
    const versions = list(d)
      .filter((x) => x.isDirectory() && /^\d+\.\d+$/.test(x.name))
      .map((x) => x.name);
    if (versions.length) {
      m.versionFolders = versions;
      if (semver.coerce(minor || ""))
        m.selectedFolder = versions
          .filter(
            (v) =>
              semver.coerce(v) &&
              semver.lte(semver.coerce(v), semver.coerce(minor)),
          )
          .sort((a, b) =>
            semver.rcompare(semver.coerce(a), semver.coerce(b)),
          )[0];
      else m.partial = true;
    }
    m.customLayout = fs.existsSync(j(d, "LoadFolders.xml"));
    if (m.customLayout) {
      m.partial = true;
      m.metadataNote =
        "Custom LoadFolders.xml detected. Conditional XML precedence unverified.";
    }
    m.alternatives = [];
    for (let x of rows("modDependencies")) {
      let id = clean(x.packageId);
      if (!id) throw Error("Missing dependency packageId");
      m.requires.push(id);
      let alts = strings(many(x.alternativePackageIds?.li));
      if (alts.length && (!minor || parseFloat(minor) >= 1.6))
        m.alternatives.push([id, ...alts]);
    }
    for (let [k, key] of [
      ["after", "loadAfter"],
      ["before", "loadBefore"],
      ["forceAfter", "forceLoadAfter"],
      ["forceBefore", "forceLoadBefore"],
      ["incompatible", "incompatibleWith"],
    ])
      m[k] = strings(rows(key));
  }
  if (
    format === "bannerlord-submodule" &&
    fs.existsSync(j(d, "SubModule.xml"))
  ) {
    let a = xml(read(j(d, "SubModule.xml"))).Module;
    if (!clean(a?.Id?.["@value"])) {
      m.name = clean(a?.Name?.["@value"]) || m.name;
      m.metadataNote =
        "Module ID unavailable. Directory name is a provisional identifier.";
      m.partial = true;
      return;
    }
    m.metadataState = "Parsed";
    m.id = clean(a.Id["@value"]);
    m.version = clean(a.Version?.["@value"]);
    m.name = clean(a.Name?.["@value"]) || m.name;
    for (let x of many(a.DependedModules?.DependedModule)) {
      let id = clean(x["@Id"]);
      if (!id) throw Error("Missing DependedModule Id");
      m[lower(x["@Optional"]) === "true" ? "optional" : "requires"].push(id);
      if (x["@DependentVersion"])
        m.requiresVersions[lower(id)] = x["@DependentVersion"];
    }
    m.before = strings(
      many(a.ModulesToLoadAfterThis?.Module).map((x) => x["@Id"]),
    );
    m.incompatible = strings(
      many(a.IncompatibleModules?.Module).map((x) => x["@Id"]),
    );
  }
  if (m.plugin) {
    let b = Buffer.alloc(1024 * 1024),
      fd = fs.openSync(d, "r");
    try {
      b = b.subarray(0, fs.readSync(fd, b));
    } finally {
      fs.closeSync(fd);
    }
    if (b.toString("ascii", 0, 4) !== "TES4") throw Error("No TES4 header");
    if (b.length < 24 || 24 + b.readUInt32LE(4) > b.length)
      throw Error("Truncated or oversized TES4 header");
    const end = 24 + b.readUInt32LE(4);
    m.masterFlag = !!(b.readUInt32LE(8) & 1);
    for (let i = 24; i < end;) {
      if (i + 6 > end) throw Error("Truncated TES4 subrecord");
      let n = b.readUInt16LE(i + 4);
      if (i + 6 + n > end) throw Error("Invalid TES4 field size");
      if (
        b.toString("ascii", i, i + 4) === "MAST" &&
        (!n || b[i + 5 + n] !== 0)
      )
        throw Error("Invalid master name");
      if (b.toString("ascii", i, i + 4) === "MAST")
        m.requires.push(b.toString("utf8", i + 6, i + 5 + n));
      i += 6 + n;
    }
    m.metadataState = "Parsed";
  }
}
function inventory(g, a, errors) {
  const def = a.def || registry.get(g.id),
    descriptors = def?.metadata === "paradox-descriptor",
    plugins = def?.metadata === "tes4-plugin";
  let mods = [],
    seen = new Set(),
    external = new Map(),
    targets = new Map(),
    enabled;
  const pathKey = (f) =>
    process.platform === "win32" ? lower(p.resolve(f)) : p.resolve(f);
  const warn = (text) => {
    if (errors.length < 500) errors.push(text);
  };
  function children(root) {
    try {
      if (fs.lstatSync(root).isSymbolicLink() && !g.extra?.includes(root)) {
        warn("Skipped linked root. Add its target manually: " + root);
        return [];
      }
      let entries = fs.readdirSync(root, { withFileTypes: true });
      for (let f of entries)
        if (f.isSymbolicLink())
          warn(
            "Skipped link. Add the real parent folder manually: " +
              j(root, f.name),
          );
      return entries
        .filter((x) => !x.isSymbolicLink())
        .sort((x, y) => x.name.localeCompare(y.name));
    } catch (e) {
      if (e.code !== "ENOENT" || g.extra?.includes(root)) warn(e.message);
      return [];
    }
  }
  try {
    enabled = a.order()?.map(lower);
  } catch (e) {
    warn("Load list: " + e.message);
  }
  if (!g.order && g.config && !fs.existsSync(g.config))
    warn("Missing activation file: " + g.config);
  if (g.missing || !fs.existsSync(g.dir))
    warn("Game installation unavailable: " + g.dir);
  function add(path, workshop, info = {}, plugin = false, tracked = true) {
    let missing = false,
      key;
    try {
      let s = fs.lstatSync(path);
      if (s.isSymbolicLink() || !(plugin ? s.isFile() : s.isDirectory())) {
        warn("Skipped link or unexpected entry: " + path);
        return;
      }
      key = pathKey(fs.realpathSync.native(path));
    } catch (e) {
      if (e.code !== "ENOENT") {
        warn(e.message);
        return;
      }
      missing = true;
      key = pathKey(path);
    }
    if (seen.has(key)) return;
    seen.add(key);
    let name = p.basename(path),
      m = {
        name,
        id: workshop || name,
        path,
        workshop,
        plugin,
        subscribed: null,
        status: missing ? "Missing" : tracked ? "Installed" : "Untracked",
        workshopManifest: info.manifest || null,
        updated: +info.timeupdated || null,
        external: external.get(pathKey(path)),
        missing,
        requires: [],
        after: [],
        before: [],
        forceAfter: [],
        forceBefore: [],
        optional: [],
        replace: [],
        incompatible: [],
        requiresVersions: Object.create(null),
        metadataState: "Unknown",
        count: 0,
        size: 0,
        modified: 0,
      };
    try {
      if (!missing) a.metadata(m);
      if (m.descriptor) m.metadataState = "Parsed";
      if (!clean(m.id) || !clean(m.name)) throw Error("Invalid ID or name");
      if (!missing && !plugin) {
        let children = list(path);
        if (!children.length) m.status = "Empty";
        if (m.metadataState === "Unknown" && specs[g.id])
          m.metadataNote ??= "No recognized manifest for this adapter.";
      }
    } catch (e) {
      m.metadataState = "Invalid";
      m.partial = true;
      m.metadataNote = e.message;
      warn(path + " " + e.message);
    }
    m.id = clean(m.id) || workshop || name;
    m.name = clean(m.name) || name;
    for (let k of [
      "requires",
      "after",
      "before",
      "forceAfter",
      "forceBefore",
      "optional",
      "replace",
      "incompatible",
    ])
      m[k] = strings(m[k]);
    m.before = strings([...m.before, ...m.forceBefore]);
    m.after = strings([...m.after, ...m.forceAfter]);
    m.alias = [
      m.id,
      name,
      m.name,
      workshop,
      m.publishedId,
      m.external && p.basename(m.external),
      workshop && "ugc_" + workshop + ".mod",
      // CK3 saves, dlc_load.json and Irony list descriptors as "mod/<file>.mod".
      m.external && "mod/" + p.basename(m.external),
      workshop && descriptors && "mod/ugc_" + workshop + ".mod",
      path,
    ]
      .filter(Boolean)
      .map(lower);
    m.pos = null;
    m.enabled = null;
    m.activationSource = "Unknown";
    mods.push(m);
  }
  // Paradox launcher games: read every launcher descriptor (mod/*.mod) before
  // any folder is indexed, so a Workshop folder without its own descriptor.mod
  // still gets the name, version and dependencies the game reads from
  // mod/ugc_<id>.mod.
  if (descriptors)
    for (let d of a.dirs)
      for (let f of children(d).filter(
        (x) => x.isFile() && /\.mod$/i.test(x.name),
      ))
        try {
          let file = j(d, f.name),
            v = script(read(file)).find((x) => x.k === "path")?.v;
          if (
            typeof v !== "string" ||
            !v ||
            v.includes("..") ||
            /^[\\/]{2}/.test(v)
          )
            continue;
          let target = p.isAbsolute(v) ? p.resolve(v) : p.resolve(d, "..", v);
          if (pathKey(target) === pathKey(p.parse(target).root)) {
            warn("Descriptor path is a drive or filesystem root: " + file);
            continue;
          }
          // Bind by descriptor filename wherever the target lives, and index it
          // automatically below so dlc_load.json entries always find a provider.
          external.set(pathKey(target), file);
          targets.set(pathKey(target), target);
          if (!fs.existsSync(target))
            warn("External mod path missing: " + file);
        } catch (e) {
          warn(e.message);
        }
  // Inventory Workshop entries before any equivalent custom paths. Never infer
  // subscription from an installation receipt or a leftover item directory.
  for (let lib of new Set(g.libraries || [g.lib].filter(Boolean))) {
    if (!/^\d+$/.test(g.id)) continue;
    let dir = j(lib, "workshop/content", g.id),
      items = {},
      details = {};
    try {
      let manifest = j(lib, "workshop/appworkshop_" + g.id + ".acf");
      if (fs.existsSync(manifest)) {
        let data = kv(read(manifest)).appworkshop;
        if (!data || (data.appid && data.appid !== g.id))
          throw Error("Invalid AppWorkshop manifest");
        items = data.workshopitemsinstalled || {};
        details = data.workshopitemdetails || {};
      }
    } catch (e) {
      warn("Workshop " + lib + ": " + e.message);
    }
    let numeric = (d) =>
      children(d)
        .filter((x) => x.isDirectory() && /^\d+$/.test(x.name))
        .map((x) => x.name);
    let pending = new Set(numeric(j(lib, "workshop/downloads", g.id)));
    for (let id of new Set([
      ...numeric(dir),
      ...Object.keys(items),
      ...pending,
    ])) {
      if (!/^\d+$/.test(id)) continue;
      let root = j(dir, id),
        info = items[id];
      let before = mods.length;
      let sub =
        def?.workshopSubfolder &&
        list(dir).some((x) => x.name === id && x.isDirectory())
          ? children(j(root, def.workshopSubfolder)).filter((x) =>
              x.isDirectory(),
            )
          : [];
      if (sub.length)
        for (let c of sub)
          add(j(root, def.workshopSubfolder, c.name), id, info, false, !!info);
      else add(root, id, info, false, !!info);
      for (let m of mods.slice(before)) {
        if (pending.has(id))
          m.status = m.missing ? "Incomplete" : "Pending update";
        else if (
          !m.missing &&
          details[id]?.timeupdated &&
          +details[id].timeupdated > m.updated &&
          m.updated
        )
          m.status = "Update indicated";
      }
    }
  }
  for (let d of a.dirs) {
    let entries = children(d);
    for (let x of entries) {
      if (plugins && d === a.vanilla) {
        if (x.isFile() && /\.(esm|esp|esl)$/i.test(x.name))
          add(j(d, x.name), null, {}, true);
      } else if (x.isDirectory()) add(j(d, x.name));
    }
  }
  for (let t of targets.values()) add(t);
  // Packages that ship with the game (RimWorld's Core and DLC in Data).
  if (def?.builtinPackages) {
    let data = registry.expand(def.builtinPackages, { game: g.dir });
    for (let x of children(data))
      if (
        x.isDirectory() &&
        list(j(data, x.name)).some(
          (e) => e.isDirectory() && e.name === "About",
        ) &&
        fs.existsSync(j(data, x.name, "About/About.xml"))
      ) {
        let n = mods.length;
        add(j(data, x.name));
        if (mods.length > n) mods[n].builtin = true;
      }
  }
  if (enabled) {
    let index = new Map();
    function bind(key, m) {
      if (!key) return;
      let k = lower(key),
        bucket = index.get(k) || new Set();
      bucket.add(m);
      index.set(k, bucket);
    }
    for (let m of mods) {
      m.activationSource = g.order
        ? "Manual checklist"
        : p.basename(a.configs[0] || "");
      if (g.order || !plugins) m.enabled = false;
      if (g.order) {
        bind(m.path, m);
        continue;
      }
      if (descriptors) {
        if (m.external) bind(p.basename(m.external), m);
        if (m.workshop) bind("ugc_" + m.workshop + ".mod", m);
        if (!m.external && !m.workshop) m.enabled = null;
      } else if (def?.activation?.format === "paradox-content-load") {
        bind(contentKey(m.path), m);
      } else {
        if (!m.amlDisabled) bind(m.id, m);
        if (def?.metadata === "rimworld-about" && m.workshop)
          bind(m.id + "_steam", m);
        if (def?.metadata === "gem-modinfo" && m.workshop)
          bind("mod_" + m.workshop, m);
      }
    }
    for (let [pos, id] of enabled.entries()) {
      let candidates = [...(index.get(id) || [])];
      if (!candidates.length) {
        warn("Active list entry has no indexed provider: " + id);
        continue;
      }
      if (candidates.length > 1) {
        warn("Ambiguous activation: " + id);
        for (let m of candidates) {
          m.enabled = null;
          m.activationAmbiguous = true;
          m.pos = null;
        }
        continue;
      }
      let m = candidates[0];
      if (m.pos) {
        warn("Duplicate activation entry: " + id);
        continue;
      }
      if (m.activationAmbiguous) continue;
      m.pos = pos + 1;
      m.enabled = true;
    }
  }
  for (let m of mods) {
    if (m.amlDisabled) {
      m.pos = null;
      m.enabled = false;
      m.activationSource = "AML disabled descriptor";
    }
    for (let group of m.alternatives || []) {
      let index = m.requires.indexOf(group[0]);
      if (index < 0) continue;
      let match =
        group.find((id) =>
          mods.some(
            (x) => !x.missing && x.enabled && lower(x.id) === lower(id),
          ),
        ) ||
        group.find((id) =>
          mods.some((x) => !x.missing && lower(x.id) === lower(id)),
        );
      if (match) m.requires[index] = match;
    }
  }
  return mods.sort((x, y) => (x.pos || Infinity) - (y.pos || Infinity));
}
module.exports = { adapter, inventory, specs, wotcOf };
