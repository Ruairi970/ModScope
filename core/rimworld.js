// Direct XML declarations only. Do not evaluate arbitrary XPath or invoke patch classes.
const { xml, many } = require("./formats");
const { createHash } = require("crypto");
function definitions(path, text) {
  const root = xml(text),
    records = [];
  function add(key, obj, kind) {
    let json = JSON.stringify(obj);
    records.push({
      key,
      rimworld: true,
      kind,
      val: createHash("sha256").update(json).digest("hex"),
      sample: json.slice(0, 260),
    });
  }
  if (/(^|\/)defs\//.test(path)) {
    for (const [type, items] of Object.entries(root.Defs || {}))
      for (let item of many(items)) {
        if (typeof item?.defName === "string" && item.defName)
          add("def/" + type + "/" + item.defName, item, "Def");
        if (typeof item?.["@Name"] === "string")
          add("parent/" + item["@Name"], item, "abstract parent");
        if (typeof item?.["@ParentName"] === "string")
          add(
            "parent/" + item["@ParentName"],
            item["@ParentName"],
            "reference",
          );
      }
  }
  if (/(^|\/)patches\//.test(path))
    for (let op of many(root.Patch?.Operation)) {
      let type = op?.["@Class"];
      if (
        ![
          "PatchOperationAdd",
          "PatchOperationReplace",
          "PatchOperationRemove",
          "PatchOperationInsert",
        ].includes(type) ||
        typeof op.xpath !== "string"
      )
        continue;
      add(
        "xpath/" + op.xpath.trim().replace(/^\/+/, ""),
        op,
        type.slice("PatchOperation".length),
      );
    }
  return records;
}
function analyze({ g, mods, defs, refs, issue }) {
  let minor = String(g.version || "").match(/^\d+\.\d+/)?.[0];
  function visible(e) {
    let v = e.file.match(/^(\d+\.\d+)\//)?.[1];
    return (
      e.rimworld &&
      mods[e.i].enabled === true &&
      (!v || v === mods[e.i].selectedFolder) &&
      !mods[e.i].customLayout
    );
  }
  const parents = new Set();
  for (const [key, all] of defs) {
    const group = all.filter(visible);
    if (!group.length) continue;
    if (key.startsWith("parent/")) parents.add(key);
    let ids = [...new Set(group.map((x) => x.i))];
    if (ids.length < 2) continue;
    let patch = key.startsWith("xpath/"),
      same = new Set(group.map((x) => x.val)).size === 1;
    let additive =
      patch && group.every((x) => ["Add", "Insert"].includes(x.kind));
    let action = patch
      ? additive
        ? "These operations add siblings. Verify unique identifiers if the game reports duplicates."
        : "Inspect patch sequencing. Replacing or removing this XPath target can undo another patch or leave it without a target."
      : "Compare all providers of this Def type and ID. Check inherited values and the final XML before disabling a provider.";
    issue(
      "Definitions",
      same || additive ? "Informational" : "Moderate",
      (same ? "Matching " : additive ? "Additions at " : "Competing ") + key,
      ids,
      action,
      group[0].file,
      same ? "Confirmed" : "Moderate",
      group.slice(0, 60),
      {
        rule: patch ? "rimworld.directXPath" : "rimworld.defName",
        expected: additive || same,
      },
    );
  }
  for (let ref of refs.filter(visible))
    if (!parents.has(ref.key))
      issue(
        "References",
        "Low",
        "Unresolved XML parent • " + ref.key,
        [ref.i],
        "Check active core and DLC definitions and conditional patches before changing mods.",
        ref.file,
        "Weak",
        [ref],
      );
}
module.exports = { definitions, analyze };
