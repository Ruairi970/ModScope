// Plain script with no requires: the Optimise view
// loads this same file in the renderer (window.TickBench), the worker and tests
// load it with require().
// Tick Lab benchmark maths. One run = the real time `performance_test 5 years`
// took from the same save copy, plus optional timer_dump average and maximum ms
// per tick. Runs are grouped by label (baseline or a named change). A change is
// only called faster when its median beats the baseline's by more than the
// run-to-run spread of both groups.
(() => {
  const DAYS = 5 * 365; // days simulated by `performance_test 5 years`
  const MIN_RUNS = 3;

  function median(xs) {
    const v = xs.filter(Number.isFinite).sort((a, b) => a - b);
    if (!v.length) return null;
    const m = v.length >> 1;
    return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
  }
  const spread = (xs) => {
    const v = xs.filter(Number.isFinite);
    return v.length ? Math.max(...v) - Math.min(...v) : null;
  };
  const daysPerMinute = (seconds) =>
    seconds > 0 ? (DAYS * 60) / seconds : null;
  const r2 = (x) => (x == null ? null : Math.round(x * 100) / 100);

  // Check one run typed by the user or read from a log. Returns a clean record or
  // throws with a plain reason.
  function run(x, now = Date.now()) {
    const seconds = Number(x.seconds);
    if (!(seconds > 0 && seconds < 86400))
      throw Error("Enter the elapsed time in seconds (more than 0).");
    const opt = (v) => {
      if (v === "" || v == null) return null;
      const n = Number(v);
      if (!(n >= 0)) throw Error("Milliseconds per tick must be a number.");
      return n;
    };
    const label =
      String(x.label || "baseline")
        .trim()
        .slice(0, 60) || "baseline";
    return {
      label,
      seconds,
      avgMs: opt(x.avgMs),
      maxMs: opt(x.maxMs),
      note: String(x.note || "").slice(0, 200),
      time: x.time || now,
    };
  }

  // Summary per label: median seconds, days per minute and spread.
  function summarise(runs) {
    const by = new Map();
    for (const r of runs || []) {
      if (!by.has(r.label)) by.set(r.label, []);
      by.get(r.label).push(r);
    }
    return [...by].map(([label, rs]) => {
      const secs = rs.map((r) => r.seconds),
        dpm = secs.map(daysPerMinute);
      return {
        label,
        runs: rs.length,
        enough: rs.length >= MIN_RUNS,
        medianSeconds: r2(median(secs)),
        daysPerMinute: r2(median(dpm)),
        spread: r2(spread(dpm)),
        avgMs: r2(median(rs.map((r) => r.avgMs ?? NaN))),
        maxMs: r2(median(rs.map((r) => r.maxMs ?? NaN))),
      };
    });
  }

  // Compare a change with the baseline. verdict: "faster", "slower", "no clear
  // difference" or "need more runs".
  function compare(runs, change, baseline = "baseline") {
    const s = summarise(runs),
      b = s.find((x) => x.label === baseline),
      c = s.find((x) => x.label === change);
    if (!b || !c || !b.enough || !c.enough)
      return {
        verdict: "need more runs",
        detail:
          "Record at least " +
          MIN_RUNS +
          " runs each of " +
          baseline +
          " and " +
          change +
          " from the same save copy.",
        baseline: b || null,
        change: c || null,
      };
    const diff = c.daysPerMinute - b.daysPerMinute,
      noise = Math.max(b.spread, c.spread);
    const verdict =
      Math.abs(diff) <= noise
        ? "no clear difference"
        : diff > 0
          ? "faster"
          : "slower";
    return {
      verdict,
      diff: r2(diff),
      percent: r2((100 * diff) / b.daysPerMinute),
      noise: r2(noise),
      detail:
        verdict === "no clear difference"
          ? "The difference (" +
            r2(diff) +
            " days per minute) is within the run-to-run spread (" +
            r2(noise) +
            "). Keep the setting that suits you; it does not measurably change speed."
          : change +
            " is " +
            r2(Math.abs((100 * diff) / b.daysPerMinute)) +
            "% " +
            verdict +
            " than " +
            baseline +
            " (" +
            r2(c.daysPerMinute) +
            " vs " +
            r2(b.daysPerMinute) +
            " days per minute, spread " +
            r2(noise) +
            ").",
      baseline: b,
      change: c,
    };
  }

  const TickBench = {
    median,
    spread,
    daysPerMinute,
    run,
    summarise,
    compare,
    DAYS,
    MIN_RUNS,
  };
  if (typeof module === "object" && module.exports) module.exports = TickBench;
  else globalThis.TickBench = TickBench;
})();
