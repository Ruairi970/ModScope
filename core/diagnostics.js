const { files } = require("./scan"),
  { tracker } = require("./estimate"),
  { advise } = require("./advice"),
  { lower, read } = require("./discovery"),
  { xml, many, script } = require("./formats"),
  fs = require("fs");

function logs(paths, errors = []) {
  const items = [],
    seen = new Set();
  for (let path of paths)
    for (let [file, stat] of files(path, errors)) {
      if (!/\.(log|txt|rpt|crash|json|out|log\.\d+|log\.old|err)$/i.test(file))
        continue;
      let id = process.platform === "win32" ? lower(file) : file;
      if (seen.has(id)) continue;
      if (items.length >= 2000) {
        errors.push(
          "Stopped discovery at 2,000 log files. Select a smaller folder.",
        );
        break;
      }
      seen.add(id);
      items.push({ file, time: stat.mtimeMs, size: stat.size });
    }
  return items.sort((a, b) => b.time - a.time);
}
const games = [
  [
    "1158310",
    "Crusader Kings III",
    /\b(?:crusader kings (?:iii|3)|ck3\.exe)\b/i,
  ],
  ["268500", "XCOM 2", /\b(?:xcom[ ]?2|XComGame|XComTacticalController)\b/i],
  ["294100", "RimWorld", /\bRimWorld\b/i],
  ["489830", "Skyrim SE", /\bSkyrimSE(?:\.exe)?\b/i],
  ["377160", "Fallout 4", /\bFallout ?4\b/i],
  ["108600", "Project Zomboid", /\bProject ?Zomboid(?:64)?\b/i],
  ["261550", "Bannerlord", /\b(?:Bannerlord|TaleWorlds\.MountAndBlade)\b/i],
  ["400750", "Gates of Hell", /\bGates of Hell\b/i],
];
const rules = [
  [
    "Publication error",
    /HTTP\/[\d.]+\s+[45]\d\d|(?:log publishing|uploading logs|log upload).*(?:denied|exception|failure|unauthori[sz]ed)/i,
    "Low",
    "Check the publishing service separately. This message alone does not show a gameplay failure.",
  ],
  [
    "Memory",
    /out of memory|outofmemory|bad_alloc|memory allocation failed|failed to allocate \d+/i,
    "High",
    "Check memory pressure, page file and asset sizes before attributing a mod.",
  ],
  [
    "Access violation",
    /access[_ ]violation|\b0xc0000005\b|segmentation fault|SIGSEGV/i,
    "High",
    "Compare faulting modules and stack frames across failures. A module can be a victim.",
  ],
  [
    "Exception",
    /\w+exception\b|exception(?:_code| code)|unhandled (?:error|exception)|\bexception\b/i,
    "High",
    "Inspect the exception type and first relevant stack frames. Compare with a successful run.",
  ],
  [
    "Fatal error",
    /\bfatal(?:error)?\b|crash(?:ed|ing| report| detected)|panic:/i,
    "High",
    "Preserve this report and reproduce the same failure using a duplicate playset.",
  ],
  [
    "Assertion",
    /assert(?:ion)?[ :_-]*(?:failure|failed)|\bassert\s*\(/i,
    "Moderate",
    "Review the asserted condition and related call stack.",
  ],
  [
    "Dependency",
    /dependenc|missing master|missing dlc|load (?:assembly|package)|required mod/i,
    "Moderate",
    "Check package identity, dependency versions and DLC against the active launcher profile.",
  ],
  [
    "Save loading",
    /load(?:ing)? (?:a )?(?:save|campaign)|savegame|save file/i,
    "Moderate",
    "Compare the save metadata with the working playset. Test a copy only.",
  ],
  [
    "Script syntax",
    /syntax|pars(?:ing|er|e)\b|unexpected token|unclosed|unexpected end of (?:file|input)/i,
    "Moderate",
    "Inspect the referenced file and line, then verify the expected script format for this game version.",
  ],
  [
    "Graphics",
    /shader|animation|texture|material|mesh|\.dds\b|\.nif\b|graphic(?:al)? resource/i,
    "Low",
    "Compare the referenced asset providers. Check for visible symptoms before changing mods.",
  ],
  [
    "Configuration",
    /config|unsupported (?:option|value)|unknown (?:option|key)|\.ini\b/i,
    "Moderate",
    "Compare the affected setting and array operations with the last working configuration.",
  ],
  [
    "Scope or event target",
    /\bscope\b|context switch|event target|event_target/i,
    "Moderate",
    "Check which object the event expects and whether the triggering action provided it.",
  ],
  [
    "Script reference",
    /\b(?:script|trigger|effect|culture|trait|character|title|modifier|alias|entity|activity|definition|reference|defname|xref|event)\b|_trigger\b|_effect\b|cross-reference/i,
    "Moderate",
    "Compare the calling script and target definition separately. Check dependencies and replacement evidence.",
  ],
  [
    "Resource",
    /resource|asset|file|path|\.xml\b|\.upk\b|\.pak\b/i,
    "Moderate",
    "Check the referenced path, filename case and enabled providers.",
  ],
  [
    "Warning",
    /\bwarn(?:ing)?\b/i,
    "Low",
    "Compare with a successful session before changing the playset.",
  ],
  [
    "Diagnostic",
    /./,
    "Low",
    "Check the surrounding context and reproduce the symptom before making changes.",
  ],
];
const fault =
  /error|(?:^|[\s[])(?:err|warn|fatal|panic)\b|exception|violation|\bassert(?:ion)?\b|warning|failed|failure|missing|invalid|unsupported|unresolved|could(?:n.t| not)|cannot|\bcan't|unable|not found|does not exist|unexpected|unknown (?:key|type|token|trigger|effect|reference|option)|crashed|crash (?:report|detected)|null (?:object|reference|character)|segmentation fault|SIGSEGV|out of memory|bad_alloc|0xc0000005/i;
const stamp =
  /^\[?((?:\d{4}[-.]\d\d[-.]\d\d[ T-])?\d\d[:.]\d\d[:.]\d\d(?:[.,:]\d+)?Z?|\d{1,8}\.\d{1,4}(?=\]))\]?\s*/;
const frame =
  /^(?:\[Ref [a-f0-9]+\]|at\s+\S+|#\d+\s|0x[\da-f]+\b|(?:[\w.-]+\.dll|[\w.-]+\.exe)[!+]|(?:[\w./<>]+:){1,2}[\w<>]+\s*\(|\(wrapper |stack trace:?$|callstack:?$)/i;
const priority = { Strong: 0, Moderate: 1, Weak: 2 };
const blocked = new Set(
  "event effect trigger reference shader missing syntax null stack exception failed fatal error scope title character script class warning game version texture file line item name mod logs default debug common config unknown code alias culture invalid object master attribute trait property identifier operation context system info message".split(
    " ",
  ),
);

// Exact lookups only. No splitting a qualified identifier into words or an extension.
function correlator(s) {
  const owners = Object.assign(Object.create(null), s.owners);
  const index = Object.assign(Object.create(null), s.index);
  const aliases = new Map(),
    phrases = new Map(),
    namespaces = new Map();
  const replacements = new Map();
  for (let f of s.findings || []) {
    if (f.category !== "References") continue;
    for (const row of f.details || []) {
      if (!row.removed || !row.key) continue;
      replacements.set(row.key.split("/").pop(), row.removed);
    }
  }
  const add = (map, k, v) => {
    let a = map.get(k) || [];
    if (a.length < 40) a.push(v);
    map.set(k, a);
  };
  for (let [i, m] of s.mods.entries()) {
    for (let x of new Set(
      [m.id, m.name, m.workshop, ...(m.alias || [])].filter(Boolean).map(lower),
    )) {
      if (x.includes("/") || x.length < 3 || x.length > 180 || blocked.has(x))
        continue;
      if (x.includes(" ")) add(phrases, x.split(" ")[0], { x, i });
      else add(aliases, x, i);
    }
  }
  for (let term of Object.keys(owners))
    if (/^[\w-]{3,}\.\d+$/.test(term))
      for (let x of owners[term])
        if (x.role === "definition") add(namespaces, term.split(".")[0], x);
  return (text) => {
    let t = lower(text),
      matches = [],
      unique = new Set();
    function link(i, term, role, strength, record = {}) {
      let mod = s.mods[i];
      if (!mod || matches.length >= 40) return;
      let k = [i, role, term, record.file].join("|");
      if (unique.has(k)) return;
      unique.add(k);
      const activation = mod.missing
        ? "Missing"
        : mod.enabled === false
          ? "Disabled"
          : mod.enabled
            ? "Enabled"
            : "Unknown";
      matches.push({
        i,
        name: mod.name,
        activation,
        term,
        role,
        file: record.file,
        line: record.line,
        position: mod.pos,
        strength: activation === "Enabled" ? strength : "Weak",
      });
    }
    function lookup(term, full = false, written = term) {
      if (term.length < 3 || blocked.has(term) || /^\d+$/.test(term)) return;
      let records = owners[term];
      // A bare lower-case word as written in the log (range, label, cost) is often
      // an XML field or a common word, not the definition's own name: never a
      // strong link alone. IceCrystal or has_lance_trigger still are.
      const plain = /^[a-z]+$/.test(written);
      if (records?.length) {
        let active = records.filter(
          (x) =>
            s.mods[x.i]?.enabled &&
            x.role !== "reference" &&
            x.role !== "archive",
        );
        for (let x of records.slice(0, 40)) {
          link(
            x.i,
            term,
            x.role,
            ["reference", "archive"].includes(x.role)
              ? "Weak"
              : (full || (x.role === "definition" && !plain)) &&
                  active.length === 1
                ? "Strong"
                : "Moderate",
            x,
          );
          let replaced = replacements.get(term);
          if (replaced)
            link(replaced.by, term, "covers indexed definition", "Moderate", {
              file: replaced.source,
            });
        }
      } else
        for (let i of index[term] || []) link(i, term, "index term", "Weak");
      if (!records && /^[\w-]+\.\d+$/.test(term)) {
        for (let x of namespaces.get(term.split(".")[0]) || [])
          link(x.i, term, "related event namespace", "Weak", x);
      }
      for (let i of aliases.get(term) || [])
        link(
          i,
          term,
          t.startsWith("[" + term + "]") ? "log prefix" : "mod identifier",
          "Moderate",
        );
    }
    for (let m of t.matchAll(
      /(?:workshop\/content\/\d+\/|(?:workshop|publishedfileid)(?:\s+id)?[ =:#"']+)(\d{3,})\b/g,
    ))
      for (let i of aliases.get(m[1]) || [])
        if (String(s.mods[i].workshop) === m[1])
          link(i, m[1], "Workshop ID", "Strong");
    // CK3 names a mod by its launcher descriptor, e.g. "file: mod/ugc_123.mod".
    for (let m of t.matchAll(/(?:mod\/)?([\w.-]+\.mod)\b/g))
      for (let i of aliases.get(m[1]) || [])
        link(i, m[0], "launcher descriptor", "Strong");
    for (let m of t.matchAll(/[a-z0-9_./-]+/g)) {
      let term = m[0].replace(/[.]+$/, "");
      if (term.includes("/")) {
        let parts = term.split("/").slice(-24);
        for (let i = 0; i < parts.length; i++) {
          let key = parts.slice(i).join("/");
          if (owners[key] || index[key]) {
            lookup(key, i < parts.length - 1);
            break;
          }
        }
      } else lookup(term, false, text.substr(m.index, term.length));
      for (let { x, i } of phrases.get(term) || []) {
        let end = m.index + x.length;
        if (t.startsWith(x, m.index) && !/[a-z0-9_]/.test(t[end] || ""))
          link(i, x, "display name", "Weak");
      }
    }
    return matches;
  };
}

async function diagnose(paths, s, progress = () => {}) {
  const errors = [],
    groups = new Map(),
    sessions = [],
    items = logs(paths, errors),
    correlate = correlator(s);
  let lines = 0,
    dropped = 0,
    truncated = 0,
    bytesRead = 0;
  const report = tracker(
    items.reduce((n, x) => n + (x.size || 0), 0),
    progress,
  );
  for (let { file, time } of items.slice().reverse()) {
    let line = 0,
      tail = "",
      current = null,
      previous = "",
      session = null;
    function openSession() {
      session = { file, start: line, end: line, game: null, version: null };
      if (sessions.length < 10000) sessions.push(session);
      else throw Error("Session count limit reached. Choose a smaller log.");
      previous = "";
      current = null;
    }
    function parse(raw) {
      line++;
      ++lines;
      if (raw.length > 4096) truncated++;
      const text = raw.slice(0, 4096).trim();
      const ts = text.match(stamp);
      let msg = text.slice(ts?.[0].length || 0);
      if (
        !session ||
        /^(?:log file open|starting (?:new )?(?:game session|session)|(?:new )?session (?:start|begin)|initializing engine\b)/i.test(
          msg,
        )
      )
        openSession();
      session.end = line;
      if (ts) {
        session.firstTime ??= ts[1];
        session.lastTime = ts[1];
      }
      if (!session.game && line - session.start < 256) {
        let found = games.find(([, , re]) => re.test(msg));
        if (found) {
          session.game = found[1];
          session.gameId = found[0];
        }
      }
      if (!session.version && line - session.start < 256) {
        let v = msg.match(
          /(?:^|\s)(?<!engine )(?<!unity )(?:(?:game[ _])?version|rimworld|ck3|xcom ?2|crusader kings iii)[: =v]+(\d+\.\d+(?:\.\d+){0,3})\b/i,
        );
        if (v) session.version = v[1];
      }
      if (!msg) {
        current = null;
        return;
      }
      if (
        current &&
        line - current.last.line < 24 &&
        frame.test(msg) &&
        !/^0x[cC]0000005/i.test(msg)
      ) {
        if (current.stack.length < 12 && current.count === 1) {
          current.stack.push(msg.slice(0, 400));
          if (current.matches.length < 40)
            for (let x of correlate(msg)) {
              if (current.matches.length >= 40) break;
              if (
                !current.matches.some((z) => z.i === x.i && z.term === x.term)
              )
                current.matches.push({
                  ...x,
                  role: "stack " + x.role,
                  strength: "Weak",
                });
            }
        }
        return;
      }
      // CK3 writes one script error over several lines: a stamped header, then
      // "Error: ..." and "Script location: ...". The detail line joins the header's
      // group and becomes part of its key, so different errors stay apart and the
      // same error repeated is counted once.
      if (
        current &&
        !ts &&
        current.count === 1 &&
        current.first.file === file &&
        current.first.line === line - 1 &&
        !current.detail &&
        /^(?:error|warning)\s*:/i.test(msg)
      ) {
        const key =
            current.key + " · " + msg.replace(/\s+/g, " ").slice(0, 400),
          id = current.session + "|" + key,
          same = groups.get(id);
        groups.delete(current.id);
        if (same) {
          same.count++;
          same.last = current.last;
          current = same;
        } else {
          current.key = key;
          current.id = id;
          current.detail = true;
          current.matches.push(
            ...correlate(msg).slice(0, 40 - current.matches.length),
          );
          groups.set(id, current);
        }
        return;
      }
      if (
        current &&
        line - current.last.line < 5 &&
        /^(?:file|source|script location|event id|line|context)\s*[:=]/i.test(
          msg,
        )
      ) {
        if (current.count === 1) {
          current.context.push(msg.slice(0, 400));
          current.matches.push(
            ...correlate(msg).slice(0, 40 - current.matches.length),
          );
        }
        return;
      }
      current = null;
      let signal = msg.replace(
        /\b(?:no|0)\s+(?:errors?|warnings?|failures?|exceptions?)\b|\b(?:errors?|warnings?|failures?|exceptions?)\s*[:=]\s*0\b/gi,
        "",
      );
      signal = signal.replace(
        /\b(?:error|warning|exception)\.(?:log|txt|dll)\b/gi,
        "",
      );
      if (
        !fault.test(signal) ||
        /^(?:enable|disable|installed|installing|registering) (?:the )?(?:crash|exception) (?:handler|reporter)/i.test(
          msg,
        )
      ) {
        previous = msg.slice(0, 280);
        return;
      }
      const key = msg
        .replace(/0x[0-9a-f]{6,}/gi, (x) =>
          /^0xc[0-9a-f]{7}$/i.test(x) ? x : "0x…",
        )
        .replace(/\s+/g, " ")
        .trim();
      const id = sessions.length + "|" + key,
        loc = { file, line, stamp: ts?.[1] || null, time };
      if (groups.has(id)) {
        current = groups.get(id);
        current.last = loc;
        current.count++;
        previous = "";
        return;
      }
      if (groups.size >= 5000) {
        dropped++;
        return;
      }
      let [category, , severity, action] = rules.find(([, pattern]) =>
        pattern.test(msg),
      );
      if (/\bwarn(?:ing)?\b/i.test(msg) && !/\bfatal\b/i.test(msg))
        severity = "Low";
      if (category !== "Publication error" && /\bfatal\b/i.test(msg))
        severity = "High";
      current = {
        id,
        key,
        category,
        severity,
        strength: "Strong",
        action,
        count: 1,
        first: loc,
        last: loc,
        matches: correlate(msg),
        stack: [],
        context: previous ? [previous] : [],
        session: sessions.length,
      };
      groups.set(id, current);
      previous = "";
    }
    try {
      let stream = fs.createReadStream(file, { encoding: "utf8" }),
        first = true;
      for await (let chunk of stream) {
        if (first && chunk.slice(0, 4096).includes("\0")) {
          errors.push(file + " appears binary or UTF-16. Use UTF-8 text.");
          break;
        }
        first = false;
        let parts = (tail + chunk).split("\n");
        tail = parts.pop().slice(0, 4097);
        for (let raw of parts) parse(raw);
        bytesRead += chunk.length;
        report(bytesRead, { name: "Log lines", count: lines });
      }
      if (tail) parse(tail);
    } catch (e) {
      errors.push(e.message);
    }
  }
  const rank = new Map();
  for (let session of sessions)
    if (
      session.gameId &&
      s.gameId &&
      s.gameId !== "0" &&
      String(s.gameId) !== session.gameId
    ) {
      session.excluded = true;
      errors.push(
        session.game +
          " in " +
          session.file +
          " differs from the selected game. Associations withheld for this session.",
      );
    }
  // A crash or log written by a different game version than the one installed
  // usually means the game updated (or was rolled back) under the mod list.
  const minor = (v) => String(v || "").match(/^\d+\.\d+/)?.[0];
  for (let [n, session] of sessions.entries()) {
    if (session.excluded || !session.version || !s.version) continue;
    if (minor(session.version) === minor(s.version)) continue;
    if (groups.size >= 5000) break;
    let loc = {
      file: session.file,
      line: session.start + 1,
      stamp: session.firstTime || null,
      time: items.find((x) => x.file === session.file)?.time,
    };
    groups.set(n + 1 + "|version", {
      key:
        "Log written by game version " +
        session.version +
        ", but version " +
        s.version +
        " is installed",
      category: "Game version mismatch",
      severity: "High",
      strength: "Strong",
      action:
        "Mods built for " +
        minor(s.version) +
        " may not work on " +
        minor(session.version) +
        ". Check whether the game updated, roll back with Steam betas, or update the mods.",
      count: 1,
      first: loc,
      last: loc,
      matches: [],
      stack: [],
      context: [],
      session: n + 1,
    });
  }
  for (let group of groups.values()) {
    let evidence = new Map();
    if (sessions[group.session - 1].excluded) group.matches = [];
    group.matches.sort((a, b) => priority[a.strength] - priority[b.strength]);
    for (let x of group.matches) {
      if (!["Enabled", "Unknown"].includes(x.activation)) continue;
      if (!evidence.has(x.i)) evidence.set(x.i, x.term);
      let item = rank.get(x.i) || {
        i: x.i,
        name: x.name,
        tokens: [],
        roles: [],
        activation: x.activation,
        strength: x.strength,
      };
      if (!item.tokens.includes(x.term) && item.tokens.length < 24)
        item.tokens.push(x.term);
      if (!item.roles.includes(x.role)) item.roles.push(x.role);
      if (priority[x.strength] < priority[item.strength])
        item.strength = x.strength;
      rank.set(x.i, item);
    }
    group.evidence = [...evidence];
    advise(group, s);
  }
  return {
    time: Date.now(),
    items,
    sessions,
    lines,
    errors,
    dropped,
    truncated,
    groups: [...groups.values()],
    rank: [...rank.values()].sort(
      (a, b) =>
        priority[a.strength] - priority[b.strength] ||
        a.activation.localeCompare(b.activation) ||
        String(a.name).localeCompare(String(b.name)),
    ),
  };
}

// The plaintext CK3 header can precede a compressed payload. Stop at the balanced metadata block.
function ck3Header(file) {
  let st = fs.lstatSync(file);
  if (!st.isFile()) throw Error("Select a regular save copy.");
  let b = Buffer.alloc(Math.min(st.size, 2 * 1024 * 1024)),
    fd = fs.openSync(file, "r");
  try {
    b = b.subarray(0, fs.readSync(fd, b));
  } finally {
    fs.closeSync(fd);
  }
  const text = b.toString("utf8").replace(/^\uFEFF/, "");
  const m = text.match(/^(?:SAV[0-9a-f]+\s*)?meta_data\s*=\s*\{/i);
  if (!m)
    throw Error(
      "No plaintext CK3 metadata header. Binary and encrypted saves are unsupported.",
    );
  let level = 1,
    quoted = false,
    comment = false;
  for (let i = m[0].length; i < text.length; i++) {
    let c = text[i];
    if (comment) {
      if (c === "\n") comment = false;
      continue;
    }
    if (quoted && c === "\\") {
      i++;
      continue;
    }
    if (c === '"') {
      quoted = !quoted;
      continue;
    }
    if (quoted) continue;
    if (c === "#") {
      comment = true;
      continue;
    }
    if (c === "{") level++;
    if (c === "}" && !--level) {
      let meta = script(text.slice(m[0].length, i)),
        get = (k) => meta.find((x) => x.k === k)?.v;
      let list = (k) =>
        Array.isArray(get(k))
          ? get(k)
              .filter((x) => typeof x.v === "string" && !x.k)
              .map((x) => x.v)
          : [];
      const ids = list("mods");
      return {
        gameVersion: get("version"),
        date: get("meta_date"),
        dlc: list("dlcs"),
        ids,
        coverage: ids.length
          ? "Plaintext mod labels only. Display names and saved positions may have changed."
          : "No readable mod list. This does not establish an unmodded save.",
      };
    }
  }
  throw Error("Incomplete plaintext metadata or header exceeds 2 MiB.");
}
function saveInfo(file, s, g) {
  let meta;
  if (g.id === "1158310") meta = ck3Header(file);
  else if (g.id === "294100") {
    let t = read(file, 128 * 1024 * 1024),
      m = t.match(/<meta>[\s\S]*?<\/meta>/);
    if (!m) throw Error("No readable metadata");
    let a = xml(m[0]).meta;
    meta = { gameVersion: a.gameVersion, ids: many(a.modIds?.li) };
  } else
    throw Error(
      "Save reading is available for plain CK3 metadata or RimWorld XML only.",
    );
  const { ids, ...summary } = meta;
  return {
    ...summary,
    mods: ids.map((id, i) => {
      let candidates = s.mods.filter((y) => y.alias.includes(lower(id)));
      let x = candidates.length === 1 ? candidates[0] : null;
      return {
        id,
        savePosition: i + 1,
        currentPosition: x?.pos,
        status:
          candidates.length > 1
            ? "Ambiguous identity"
            : !x || x.missing
              ? "Missing or external"
              : x.enabled === false
                ? "Disabled"
                : !x.enabled || x.pos !== i + 1
                  ? "Order unverified or changed"
                  : "Listed",
      };
    }),
  };
}
module.exports = { diagnose, logs, saveInfo };
