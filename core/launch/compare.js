// Plain script with no requires: the Launch speed view loads this file in the
// renderer (window.LaunchCompare) and tests load it with require().
// Compares measured launches grouped by label. A change is only called faster
// when its median time to the main menu beats the baseline's by more than the
// run-to-run spread of both groups.
(() => {
  const MIN_RUNS = 2;
  const median = (xs) => {
    const v = xs.filter(Number.isFinite).sort((a, b) => a - b);
    if (!v.length) return null;
    const m = v.length >> 1;
    return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
  };
  const spread = (xs) => (xs.length ? Math.max(...xs) - Math.min(...xs) : null);
  // Seconds to the main menu: the game's own marker when its log has one,
  // otherwise the start of the final 60 s of idle CPU.
  const toMenu = (r) => r.menuAt ?? r.timeToIdle ?? null;
  const AREAS = ["engine", "disk", "antivirus", "waiting", "light"];

  function summarise(runs) {
    const by = new Map();
    for (const r of runs || []) {
      if (toMenu(r) == null) continue;
      if (!by.has(r.label)) by.set(r.label, []);
      by.get(r.label).push(r);
    }
    return [...by].map(([label, rs]) => {
      const secs = rs.map(toMenu);
      const areas = {};
      for (const k of AREAS)
        areas[k] = median(rs.map((r) => r.totals?.[k] ?? NaN));
      return {
        label,
        runs: rs.length,
        enough: rs.length >= MIN_RUNS,
        median: median(secs),
        spread: spread(secs),
        commit: median(rs.map((r) => r.commitPeak)),
        areas,
      };
    });
  }

  function compare(runs, change, baseline) {
    const s = summarise(runs),
      b = s.find((x) => x.label === baseline),
      c = s.find((x) => x.label === change);
    if (!b || !c || !b.enough || !c.enough)
      return {
        verdict: "need more runs",
        detail:
          "Measure at least " +
          MIN_RUNS +
          " launches each of “" +
          baseline +
          "” and “" +
          change +
          "” to the main menu.",
        baseline: b || null,
        change: c || null,
      };
    const diff = c.median - b.median,
      noise = Math.max(b.spread, c.spread);
    const verdict =
      Math.abs(diff) <= noise
        ? "no clear difference"
        : diff < 0
          ? "faster"
          : "slower";
    const where = AREAS.map((k) => [
      k,
      (c.areas[k] ?? 0) - (b.areas[k] ?? 0),
    ]).filter(([, d]) => Math.abs(d) >= 5);
    return {
      verdict,
      diff: Math.round(diff),
      percent: Math.round((100 * diff) / b.median),
      noise: Math.round(noise),
      where,
      detail:
        (verdict === "no clear difference"
          ? "The difference (" +
            Math.round(Math.abs(diff)) +
            " s) is within the run-to-run spread (" +
            Math.round(noise) +
            " s)."
          : Math.round(Math.abs(diff)) +
            " s " +
            (diff < 0 ? "quicker" : "slower") +
            " to the main menu (median " +
            Math.round(c.median) +
            " s against " +
            Math.round(b.median) +
            " s); the spread was " +
            Math.round(noise) +
            " s.") +
        (where.length
          ? " Change by limit: " +
            where
              .map(
                ([k, d]) => k + " " + (d > 0 ? "+" : "") + Math.round(d) + " s",
              )
              .join(", ") +
            "."
          : ""),
      baseline: b,
      change: c,
    };
  }

  // Consecutive buckets with the same label, for games without log phases.
  function segments(buckets, width = 10) {
    const out = [];
    for (const b of buckets || []) {
      const last = out[out.length - 1];
      if (last && last.label === b.label && last.end === b.t) {
        last.end = b.t + width;
        last.n++;
        for (const k of ["cpu", "read", "av", "disk"])
          if (b[k] != null) last.sum[k] = (last.sum[k] || 0) + b[k];
      } else
        out.push({
          label: b.label,
          start: b.t,
          end: b.t + width,
          n: 1,
          sum: { cpu: b.cpu, read: b.read, av: b.av, disk: b.disk },
        });
    }
    return out.map((x) => ({
      label: x.label,
      start: x.start,
      seconds: x.end - x.start,
      cpu: x.sum.cpu == null ? null : Math.round((x.sum.cpu / x.n) * 10) / 10,
      read: x.sum.read == null ? null : Math.round(x.sum.read / x.n),
      av: x.sum.av == null ? null : Math.round((x.sum.av / x.n) * 10) / 10,
      disk: x.sum.disk == null ? null : Math.round(x.sum.disk / x.n),
    }));
  }

  const api = { summarise, compare, segments, toMenu, MIN_RUNS };
  if (typeof module === "object" && module.exports) module.exports = api;
  else window.LaunchCompare = api;
})();
