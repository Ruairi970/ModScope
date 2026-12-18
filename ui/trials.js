// The planner consumes observations only. A proposed list never advances the verified state.
const Trials = (() => {
  const ACTIVATION =
    /activation|active list|load list|no indexed provider/i;
  const key = (a) => a.join(","),
    same = (a, b) => key(a) === key(b),
    active = (s) =>
      s.mods
        .flatMap((m, i) => (m.enabled ? [i] : []))
        .sort((a, b) => s.mods[a].pos - s.mods[b].pos);
  function create(s, essential = [], focus = [], strategy = "Auto") {
    const all = active(s),
      set = new Set(all);
    if (
      !all.length ||
      s.mods.some((m) => !m.missing && m.enabled == null) ||
      s.errors?.some((e) => ACTIVATION.test(e))
    )
      throw Error("Verify the full active list in Load Order first.");
    if (
      all.some(
        (i) =>
          s.order.invalid.includes(i) ||
          s.mods[i].missing ||
          s.mods[i].needs.some((j) => !set.has(j)),
      )
    )
      throw Error(
        "Repair missing, ambiguous or invalid requirements and rescan first.",
      );
    if (
      s.findings.some(
        (f) => f.category === "Incompatible" && f.ids.every((i) => set.has(i)),
      )
    )
      throw Error("Resolve active declared exclusions before reproducing.");
    if (
      s.order.edges.some(
        (e) =>
          e.mandatory &&
          set.has(e.from) &&
          set.has(e.to) &&
          all.indexOf(e.from) >= all.indexOf(e.to),
      )
    )
      throw Error(
        "Fix mandatory order in a duplicate playset and rescan first.",
      );
    const t = {
      all,
      base: [],
      strategy,
      focus: [...new Set(focus.filter((i) => set.has(i)))],
      missing: s.mods.flatMap((m, i) => (m.missing ? [i] : [])),
      needs: s.mods.map((m) => m.needs),
      history: [],
      audit: [],
      last: all,
      checked: [],
      verification: "Unverified",
    };
    t.base = close(t, [...essential, ...all.filter((i) => s.mods[i].builtin)]);
    return t;
  }
  function close(t, ids) {
    const keep = new Set([...t.base, ...ids]);
    for (let i of keep) for (let j of t.needs[i]) keep.add(j);
    return t.all.filter((i) => keep.has(i));
  }
  // Remove dependants too, including indirect consumers, without dropping essentials.
  function without(t, ids, remove) {
    const drop = new Set(remove);
    let changed = true;
    while (changed) {
      changed = false;
      for (let i of ids)
        if (!drop.has(i) && t.needs[i].some((j) => drop.has(j))) {
          drop.add(i);
          changed = true;
        }
    }
    return close(
      t,
      ids.filter((i) => !drop.has(i)),
    );
  }
  function diff(t, from, to) {
    const a = new Set(from),
      b = new Set(to),
      on = to.filter((i) => !a.has(i)),
      off = from.filter((i) => !b.has(i)),
      keep = to.filter((i) => a.has(i)),
      before = from.filter((i) => b.has(i)),
      essential = t.base;
    const move = keep.filter((i, k) => before[k] !== i),
      disabled = t.needs.flatMap((_, i) =>
        a.has(i) || b.has(i) || t.missing?.includes(i) ? [] : [i],
      );
    const reasons = {};
    for (let i of [...on, ...off])
      reasons[i] = t.all.filter(
        (j) => (b.has(i) ? b.has(j) : a.has(j)) && t.needs[j].includes(i),
      );
    return {
      on,
      off,
      keep,
      disabled,
      move,
      essential,
      required: on.filter((i) => reasons[i].length),
      reasons,
    };
  }
  function verify(s, fresh, target) {
    let changes = [],
      wrong = [],
      index = new Map(s.mods.map((m, i) => [m.path, i])),
      byPath = new Map(fresh.mods.map((m) => [m.path, m]));
    for (let m of s.mods) {
      const n = byPath.get(m.path);
      if (
        !n ||
        [
          "id",
          "digest",
          "version",
          "updated",
          "missing",
          "workshopManifest",
        ].some((k) => n[k] !== m[k])
      )
        changes.push("Removed or updated • " + m.name);
    }
    for (let m of fresh.mods)
      if (!index.has(m.path)) changes.push("New installation • " + m.name);
    if (s.version !== fresh.version || s.build !== fresh.build)
      changes.push("Game version or build changed");
    const configs = JSON.stringify(s.configs) !== JSON.stringify(fresh.configs);
    if (
      JSON.stringify(s.configs?.slice(1)) !==
      JSON.stringify(fresh.configs?.slice(1))
    )
      changes.push("Secondary settings changed");
    const observed = active(fresh)
      .map((i) => index.get(fresh.mods[i].path))
      .filter((i) => i != null);
    for (let i of observed)
      if (!target.includes(i)) wrong.push("Disable " + s.mods[i].name);
    for (let i of target)
      if (!observed.includes(i)) wrong.push("Enable " + s.mods[i].name);
    if (!wrong.length && !same(target, observed))
      wrong.push("Incorrect order • follow the numbered target");
    for (let i of fresh.order.invalid)
      if (fresh.mods[i].enabled)
        wrong.push("Broken requirement • " + fresh.mods[i].name);
    // Only problems reading the active list make the observed set unknown. Size
    // limits and parse notes on large mod lists do not.
    const unknown =
      fresh.mods.some((m) => !m.missing && m.enabled == null) ||
      !!fresh.errors?.some((e) => ACTIVATION.test(e)) ||
      !fresh.configs?.length;
    return {
      changes,
      wrong,
      configs,
      observed,
      status: changes.length
        ? "Invalidated"
        : unknown
          ? "Unavailable"
          : wrong.length
            ? "Mismatch"
            : "Automatically verified",
    };
  }
  function reset(t) {
    t.checked = [];
    t.verification = "Unverified";
    delete t.check;
    delete t.retry;
  }
  function record(t, result, note = "") {
    if (
      !["Manually confirmed", "Automatically verified"].includes(t.verification)
    )
      throw Error("Confirm the configuration first.");
    const p = plan(t);
    if (!p.ids || t.paused || t.invalid) throw Error("No active trial");
    const delta = diff(t, t.last, p.ids);
    t.history.push({
      ids: p.ids,
      result,
      note,
      time: Date.now(),
      verification: t.verification,
      reason: p.reason,
      strategy: t.strategy,
      delta,
      check: t.check,
    });
    t.last = p.ids;
    reset(t);
    if (!["Pass", "Fail"].includes(result)) {
      t.paused = true;
      t.retry = p.ids;
    }
  }
  function revise(t, i, replacement) {
    if (!t.history[i]) throw Error("Select a recorded trial.");
    const removed = t.history.splice(i);
    t.audit.push({ time: Date.now(), i, removed, replacement });
    if (replacement)
      t.history.push({
        ...removed[0],
        result: replacement,
        corrected: Date.now(),
      });
    // The physical checklist remains the last observed one, even when reasoning rewinds.
    t.paused = false;
    reset(t);
    if (!replacement) t.retry = removed[0].ids;
  }
  function plan(t) {
    const { all, base, focus, history: h, strategy } = t;
    const seen = new Map(),
      counts = [];
    for (const a of h)
      if (["Pass", "Fail"].includes(a.result)) {
        let k = key(a.ids),
          x = seen.get(k) || { ids: a.ids, Pass: 0, Fail: 0 };
        x[a.result]++;
        seen.set(k, x);
      }
    counts.push(...seen.values());
    const confirmed = [];
    const finish = (outcome, reason, candidates = []) => ({
      outcome,
      reason,
      candidates,
      confirmed,
      counts,
    });
    const ask = (ids, reason, pool = all) => ({
      ...finish(
        "Testing",
        reason,
        pool.filter((i) => !base.includes(i)),
      ),
      ids,
    });
    if (t.invalid)
      return finish(
        "Invalidated",
        "Configuration changed. Restore or start a new series.",
      );
    if (t.retry)
      return ask(
        t.retry,
        "Repeat the previous observation under the same conditions.",
      );
    const mixed = counts.find((x) => x.Pass && x.Fail);
    if (mixed || strategy === "Repeat") {
      const a = mixed?.ids || all,
        x = seen.get(key(a));
      if ((x?.Pass || 0) + (x?.Fail || 0) < 5)
        return ask(
          a,
          "Repeat under identical conditions to check intermittency.",
        );
      return finish(
        mixed ? "Inconclusive" : "Repeated observations",
        mixed
          ? "The same set both passed and failed. Compare conditions before isolating."
          : "Five observations of the same set. Test a control before attributing the result.",
      );
    }
    if (!seen.has(key(all)))
      return ask(all, "Reproduce the reported symptom with the original set.");
    const originalPassed = seen.get(key(all)).Pass;
    if (originalPassed && strategy !== "Pairs")
      return finish(
        "Unable to reproduce",
        "Repeat on a copy or use Pairs to check whether another mod masks the failure.",
      );
    if (!seen.has(key(base)))
      return ask(
        base,
        "Check the minimum safe baseline with all essentials and their requirements.",
      );
    if (seen.get(key(base)).Fail)
      return finish(
        "Inconclusive",
        "The baseline also fails. Check the game, settings, DLC and essential group.",
      );
    const variable = all.filter((i) => !base.includes(i)),
      hints = focus.filter((i) => variable.includes(i));
    const propose = (lists, why, pool = all) => {
      let best,
        score = Infinity;
      const last = new Set(t.last);
      for (const ids of lists) {
        if (seen.has(key(ids))) continue;
        let flips =
          last.size + ids.length - 2 * ids.filter((i) => last.has(i)).length;
        if (flips < score) {
          best = ids;
          score = flips;
        }
      }
      return best && ask(best, why, pool);
    };
    if (
      strategy === "Pairs" ||
      strategy === "Regression" ||
      strategy === "Targeted" ||
      strategy === "Auto"
    ) {
      let options = [];
      if (hints.length && hints.length < variable.length)
        options.push(close(t, hints), without(t, all, hints));
      if (strategy === "Pairs") {
        const pool = [...new Set([...hints, ...variable])].slice(0, 12);
        for (let i = 0; i < pool.length; i++)
          for (let j = i + 1; j < pool.length; j++)
            options.push(close(t, [pool[i], pool[j]]));
      }
      const q = propose(
        options,
        "Contrast the implicated group and its requirements with the remaining mods.",
      );
      if (q && !counts.some((x) => x.Fail && !same(x.ids, all))) return q;
    }
    const failures = counts
      .filter((x) => x.Fail)
      .sort((a, b) => a.ids.length - b.ids.length);
    if (!failures.length)
      return finish(
        "Unable to reproduce",
        "No tested pair reproduced the symptom. Pair coverage is limited.",
      );
    // A failing subset is reduced independently of its supersets. Passing supersets are allowed.
    let remaining = all;
    while (true) {
      const fail = failures.find((x) =>
        x.ids.every((i) => remaining.includes(i)),
      );
      if (!fail) {
        if (!seen.has(key(remaining)))
          return ask(
            remaining,
            "Check for a separate failure without the isolated group.",
            remaining,
          );
        break;
      }
      const pool = fail.ids,
        v = pool.filter((i) => !base.includes(i));
      if (v.length > 1) {
        for (let n = 2; ; n = Math.min(v.length, 2 * n)) {
          const parts = Array.from({ length: n }, (_, i) =>
            v.slice(
              Math.floor((i * v.length) / n),
              Math.floor(((i + 1) * v.length) / n),
            ),
          );
          const options = parts.map((x) => close(t, x));
          if (strategy !== "Binary")
            options.push(...parts.map((x) => without(t, pool, x)));
          let next = propose(
            options,
            "Reduce the failing set. Keep prerequisites and prefer fewer changes among equivalent partitions.",
            pool,
          );
          if (next) return next;
          if (n === v.length) break;
          if (strategy === "Binary")
            return finish(
              "Partially isolated",
              "Neither half isolated the symptom. Switch to Delta to test interactions.",
              v,
            );
        }
      }
      const controls = v
        .map((i) => without(t, pool, [i]))
        .filter((ids) => !same(ids, pool));
      const untested = controls.find((ids) => !seen.get(key(ids))?.Pass);
      if (untested)
        return ask(untested, "Check the corresponding removal control.", pool);
      if (
        fail.Fail < 2 ||
        !h.some(
          (x, j) =>
            x.result === "Fail" &&
            same(x.ids, pool) &&
            h
              .slice(0, j)
              .some(
                (y) =>
                  y.result === "Pass" && controls.some((c) => same(c, y.ids)),
              ),
        )
      )
        return ask(
          pool,
          "Confirmation • restore the suspect set and repeat the same steps.",
          pool,
        );
      confirmed.push(v);
      remaining = without(t, remaining, v);
      if (strategy !== "Multiple" || same(remaining, base)) break;
    }
    if (strategy === "Confirmation") {
      const fix = without(t, all, confirmed.flat());
      if (!seen.has(key(fix)))
        return ask(
          fix,
          "Resolution control • test the remaining original collection without the isolated group and its dependants.",
          fix,
        );
      if (seen.get(key(fix)).Fail)
        return finish(
          "Partially isolated",
          "The proposed removal still fails. Switch to Multiple to search the remainder.",
          confirmed.flat(),
        );
    }
    const rescue = counts.find(
      (x) => x.Pass && confirmed.some((c) => c.every((i) => x.ids.includes(i))),
    );
    return finish(
      confirmed.length > 1
        ? "Multiple failures reproduced"
        : "Reproduced in testing",
      rescue
        ? "A larger set passed with these suspects present. Compare additions for a possible mitigating interaction."
        : "Repeated failure with passing removal controls. This supports the combination under tested conditions only. Dependencies may be inseparable.",
      confirmed.flat(),
    );
  }
  return {
    create,
    close,
    without,
    diff,
    plan,
    record,
    reset,
    verify,
    revise,
    active,
  };
})();
if (typeof module !== "undefined") module.exports = Trials;
