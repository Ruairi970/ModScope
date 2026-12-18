// Load order finding: how many declared ordering constraints the current order breaks,
// and how many the existing arrange() proposal (core/graph.js) would satisfy.
function positions(mods, sequence) {
  const at = new Map();
  sequence.forEach((i, n) => at.set(i, n));
  return at;
}

function current(mods) {
  const ids = mods.map((_, i) => i).filter((i) => mods[i].enabled === true);
  if (ids.every((i) => mods[i].pos))
    return ids.sort((a, b) => mods[a].pos - mods[b].pos);
  return ids; // index order is the order shown in Load Order
}

function loadOrder(s) {
  const mods = s.mods,
    order = s.order || {};
  const edges = (order.edges || []).filter(
    (e) =>
      e.type !== "incompatible" &&
      !e.skipped &&
      mods[e.from]?.enabled === true &&
      mods[e.to]?.enabled === true,
  );
  if (!edges.length)
    return {
      cards: [],
      notes: ["Load order: no ordering rules apply to the enabled mods."],
    };
  if (!order.result)
    return {
      cards: [
        {
          kind: "order",
          tone: "warning",
          confidence: "High",
          title: "Load order cannot be arranged",
          mods: order.invalid || [],
          why: "The declared requirements contradict each other, so no order satisfies them all.",
          evidence: (order.preview || []).slice(0, 6),
          risk: "Resolve the circular requirement first. See Compatibility.",
          undo: "Nothing changes until you act.",
          benefit: {},
        },
      ],
      notes: [],
    };
  const now = positions(mods, current(mods)),
    next = positions(mods, order.result);
  const ok = (at, e) =>
    at.has(e.from) && at.has(e.to) && at.get(e.from) < at.get(e.to);
  const broken = edges.filter((e) => !ok(now, e)),
    fixed = broken.filter((e) => ok(next, e));
  if (!broken.length)
    return {
      cards: [],
      notes: [
        "Load order: all " +
          edges.length +
          " declared ordering rules are already met.",
      ],
    };
  const mandatory = broken.filter((e) => e.mandatory).length;
  const name = (i) => mods[i]?.name || "Mod " + i;
  return {
    cards: [
      {
        kind: "order",
        tone: "suggestion",
        confidence: "High",
        title:
          broken.length +
          " of " +
          edges.length +
          " ordering rules are not met" +
          (mandatory ? " (" + mandatory + " required)" : ""),
        mods: [...new Set(broken.flatMap((e) => [e.from, e.to]))],
        why:
          "Mods declare which mods they must load before or after. The suggested order in Load Order meets " +
          fixed.length +
          " of the " +
          broken.length +
          " rules the current order breaks.",
        evidence: [
          ...broken
            .slice(0, 10)
            .map(
              (e) =>
                name(e.from) +
                " should load before " +
                name(e.to) +
                " · " +
                e.type +
                (e.mandatory ? " (required)" : "") +
                (e.source ? " · " + e.source : ""),
            ),
          ...(order.preview || [])
            .slice(0, 5)
            .map((x) => "Changes the winning file: " + x),
        ],
        risk: "Reordering can change which mod's version of a file wins and can affect saves. Apply in the launcher on a duplicate playset first.",
        undo: "Save a profile in Snapshots before reordering, then restore it to return to the current order.",
        benefit: { count: fixed.length },
      },
    ],
    notes: [],
  };
}

module.exports = { loadOrder, current };
