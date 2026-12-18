// Time-left estimates for long jobs.
//
// Work is counted in units of roughly one microsecond: a fixed cost per file
// for listing, opening and indexing, plus bytes of text read and parsed and
// bytes of binaries hashed. The weights were measured on CK3-style mod lists
// (docs/Performance.md); text parsing costs about 60 times more per byte than
// hashing. The live rate then fixes the scale for this machine and mod list,
// and the rate from the last run here seeds it until there is enough of this
// run to measure. The estimate is the time left for the remaining units plus
// the expected time of the step that follows.
function units(e, worked) {
  return (
    60 +
    (e.read ? e.size * 0.03 : 0) +
    (!e.read && worked ? e.size * 0.0005 : 0)
  );
}
function estimator(total, prior, after = () => 0, now = Date.now) {
  const start = now(),
    samples = [];
  let rate = prior || 0,
    shown = null,
    shownAt = 0;
  return {
    rate: () => rate,
    // done: units finished so far. Returns { percent, eta } with eta in ms,
    // or null while there is too little to go on.
    update(done) {
      const t = now(),
        elapsed = t - start,
        frac = total ? Math.min(1, done / total) : 1;
      samples.push([t, done]);
      // Measure over the most recent third of the run, not from the start, so
      // thread start-up and cold disk caches stop counting once they pass.
      while (
        samples.length > 2 &&
        samples[1][0] <= t - Math.max(1000, elapsed * 0.3)
      )
        samples.shift();
      const [t0, d0] = samples[0];
      if (done > d0 && t > t0) {
        const observed = (t - t0) / (done - d0);
        // Lean on history early; trust this run fully after a quarter of
        // the work or 2 s, whichever comes first.
        const w = prior ? Math.min(1, Math.max(frac * 4, elapsed / 2000)) : 1;
        rate = prior ? prior * (1 - w) + observed * w : observed;
      }
      const enough = prior || frac >= 0.1 || elapsed >= 2000;
      let eta = enough && rate ? (total - done) * rate + after(rate) : null;
      // Damp single slow moments (a garbage collection, a large archive):
      // follow the new figure only part of the way from the old one counted
      // down, so the time left does not jump about.
      if (eta != null && shown != null)
        eta = 0.35 * eta + 0.65 * Math.max(0, shown - (t - shownAt));
      if (eta != null) {
        shown = eta;
        shownAt = t;
      }
      return {
        percent: Math.floor(frac * 100),
        eta: eta == null ? null : Math.round(eta),
      };
    },
  };
}
// "about 40 s left", "about 3 min left". Rounded so the figure does not jitter.
function left(ms) {
  if (ms == null) return "estimating time left";
  const s = ms / 1000;
  if (s < 3) return "almost done";
  if (s < 10) return "a few seconds left";
  if (s < 60) return "about " + Math.round(s / 5) * 5 + " s left";
  if (s < 3600) return "about " + Math.round(s / 60) + " min left";
  return "about " + (s / 3600).toFixed(1) + " h left";
}
// Progress with a time-left estimate for jobs measured in one simple unit
// (bytes, files). Sends at most about seven updates a second.
function tracker(total, progress) {
  const est = estimator(total);
  let last = 0;
  return (done, fields, force = false) => {
    const now = Date.now();
    if (!force && now - last < 150) return;
    last = now;
    progress({ total, ...fields, ...est.update(done) });
  };
}
module.exports = { units, estimator, tracker, left };
