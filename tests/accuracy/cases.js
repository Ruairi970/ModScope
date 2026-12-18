// Synthetic specimens only. Expected outcomes are specified here, independent of the scanner.
// The short keys refer to fixture paths, never discovery order. No live mod uses these rules.
const games = {
  CK3: "1158310",
  WOTC: "268500",
  RimWorld: "294100",
  Skyrim: "489830",
  Fallout4: "377160",
  Bannerlord: "261550",
  Zomboid: "108600",
  Gates: "400750",
  Generic: "0",
};
const cases = [];
const fixes = {
  absent:
    /install|obtain|find|provide|add.{1,20}require|check.{1,20}(DLC|require)|verify.{1,20}(DLC|require|mod)/i,
  disabled: /enable|activate/i,
  cycle: /cycl|break|edge|constraint|contradict|order/i,
  order: /order|move|precede|before|after|sort|earlier|later/i,
  duplicate: /one|remove|duplicate|choose|keep|disable|copy/i,
  incompatible: /patch|disable|one|choose|remove/i,
  collision:
    /patch|priorit|compare|inspect|review|disable|choose|isolate|merge|keep|one|change|override|reconcil/i,
  reference:
    /check|inspect|provider|restore|define|dependency|verify|source|look up/i,
  version: /version|update|release|range|check|install/i,
  parse:
    /syntax|check|file|valid|verify|download|repair|replace|format|inspect|fix|correct/i,
};
function oracle(kind, ids, match, level = "Moderate") {
  return { kind, ids: ids.split(" "), match, level, fix: fixes[kind] };
}
const missing = (id, target) => ({
  ...oracle("absent", id, target, "High"),
  declared: true,
});
const dep = (a, b) =>
  oracle(
    "disabled",
    a + " " + b,
    /disabl|inactiv|not active|not enabled/i,
    "High",
  );
const badOrder = (ids) =>
  oracle("order", ids, /order|precede|before|after|earlier|later/i);
const collide = (match, ids = "A B", level) =>
  oracle("collision", ids, match, level);
const ref = (match, ids = "A") => oracle("reference", ids, match, "Low");
const corrupt = (match, id = "A") => oracle("parse", id, match, "Low");
function add(game, category, name, mods, expected = [], opts = {}) {
  cases.push({
    id: cases.length + 1,
    game,
    category,
    name,
    mods,
    expected,
    ...opts,
  });
}
const c = (name, mods, expected, opts) =>
  add("CK3", "Definitions", name, mods, expected, opts);
const cd = (name, mods, expected, opts) =>
  add("CK3", "Dependency", name, mods, expected, opts);
const ck = (name, dep = [], extra = "", files = {}) => ({
  "descriptor.mod":
    'name="' +
    name +
    '"\n' +
    (dep.length
      ? "dependencies = { " + dep.map((x) => '"' + x + '"').join(" ") + " }\n"
      : "") +
    extra,
  ...files,
});
const txt = (folder, key, value, id) =>
  ck(id, [], "", {
    ["common/" + folder + "/" + id + ".txt"]: key + " = { " + value + " }",
  });
const trait = (id, key, val = "diplomacy = 1") => txt("traits", key, val, id);
const evt = (id, num, val) =>
  ck(id, [], "", {
    ["events/" + id + ".txt"]:
      "namespace = crown\ncrown." +
      num +
      " = { type = character_event immediate = { " +
      val +
      " } }",
  });
const court = ck("Realm"),
  core = ck("Submod Core", ["Realm"]),
  north = ck("North", ["Realm", "Submod Core"]),
  islands = ck("Islands", ["Realm"]),
  patch = ck("Bridge", ["Islands", "North"]);
cd("Conversion absent under a submod", { I: islands }, [
  missing("I", /Realm/i),
]);
cd(
  "Registered core disabled",
  { T: court, C: core, N: north },
  [dep("N", "C")],
  { active: ["T", "N"] },
);
cd(
  "Bridge missing its maritime parent",
  { T: court, C: core, N: north, P: patch },
  [missing("P", /Islands/i)],
);
cd(
  "Bridge before one required parent",
  { T: court, C: core, N: north, P: patch, I: islands },
  [badOrder("I P")],
);
cd("Complete conversion and two-parent patch chain", {
  T: court,
  C: core,
  N: north,
  I: islands,
  P: patch,
});
cd(
  "Inactive collection unrelated to current playset",
  { I: islands, T: ck("Other") },
  [],
  { active: ["T"] },
);
cd(
  "Conversion and submod with reciprocal dependencies",
  { A: ck("Realm", ["Submod"]), B: ck("Submod", ["Realm"]) },
  [oracle("cycle", "A B", /cycle|circular|cyclic/i, "High")],
);
cd(
  "Unrelated title and duplicate remote identity",
  {
    A: ck("Old", [], 'remote_file_id="1234567"'),
    B: ck("New", [], 'remote_file_id="1234567"'),
  },
  [oracle("duplicate", "A B", /duplicate|shared id|same id/i)],
);
c("Separate traits in one category", {
  A: trait("Iron", "trait_iron"),
  B: trait("Wood", "trait_wood"),
});
c("Two identical scripted effect bodies", {
  A: txt("scripted_effects", "mint_effect", "add_gold = 1", "Amber"),
  B: txt("scripted_effects", "mint_effect", "add_gold = 1", "Silver"),
});
c(
  "Same scripted effect, different reward",
  {
    A: txt("scripted_effects", "mint_effect", "add_gold = 1", "Amber"),
    B: txt("scripted_effects", "mint_effect", "add_gold = 2", "Silver"),
  },
  [collide(/mint_effect/i)],
);
c(
  "Same trigger, incompatible predicates",
  {
    A: txt("scripted_triggers", "age_trigger", "age > 20", "Adult"),
    B: txt("scripted_triggers", "age_trigger", "age < 5", "Child"),
  },
  [collide(/age_trigger/i)],
);
c(
  "Duplicate event ID across filenames",
  {
    A: evt("GreatHall", 101, "add_gold = 10"),
    B: evt("SmallHall", 101, "add_prestige = 20"),
  },
  [collide(/crown\.101/i)],
);
c("Separate events sharing namespace", {
  A: evt("War", 42, "add_gold = 1"),
  B: evt("Peace", 43, "add_gold = 3"),
});
c(
  "Disabled mod cannot shadow active event",
  { A: evt("Old", 2, "add_gold = 1"), B: evt("New", 2, "add_gold = 3") },
  [],
  { active: ["B"] },
);
c("Event draws a trait from another mod", {
  A: trait("Lore", "rune_reader"),
  B: evt("Festival", 2, "add_trait = rune_reader"),
});
c(
  "Missing scripted trigger called in a nested scope",
  {
    A: evt(
      "Oath",
      47,
      "if = { limit = { oath_kept_trigger = yes } add_gold = 5 }",
    ),
  },
  [ref(/oath_kept_trigger/i)],
);
c(
  "Missing trait and missing dependency together",
  {
    A: {
      ...evt("Fair", 51, "add_trait = local_hero"),
      ...ck("Fair", ["Tournaments"]),
    },
  },
  [missing("A", /Tournaments/i), ref(/local_hero/i)],
);
c("Unused conversion path replacement", {
  A: ck("Clean slate", [], 'replace_path="common/culture/cultures"'),
});
c(
  "Replacement drops a referenced base culture",
  {
    T: ck("Overhaul", [], 'replace_path = "common/culture/cultures"'),
    A: evt("Roots", 111, "set_culture = culture:sunset"),
  },
  [ref(/sunset/i, "A T")],
  {
    base: {
      "common/culture/cultures/base.txt": "sunset = { color = { 1 2 3 } }",
    },
  },
);
c("Third mod supplies the referenced trait", {
  A: evt("Knights", 104, "add_trait = horse_rider"),
  B: trait("Feasts", "good_host"),
  C: trait("Mounted", "horse_rider"),
});
c("Intentional portrait override", {
  A: ck("Art", [], "", { "gfx/portraits/face.dds": "ONE" }),
  B: ck("Painter", ["Art"], "", { "gfx/portraits/face.dds": "TWO" }),
});
c("Explicit translated wording override", {
  A: ck("Lore", [], "", {
    "localization/english/a_l_english.yml": 'l_english:\n motto:0 "First"',
  }),
  B: ck("Wording", ["Lore"], "", {
    "localization/english/replace/b_l_english.yml":
      'l_english:\n motto:0 "Last"',
  }),
});
c("Heavy layered texture package", {
  A: ck(
    "Texture pack",
    [],
    "",
    Object.fromEntries(
      Array.from({ length: 160 }, (_, i) => [
        "gfx/map/tile" + i + ".dds",
        "base" + i,
      ]),
    ),
  ),
  B: ck(
    "High res",
    ["Texture pack"],
    "",
    Object.fromEntries(
      Array.from({ length: 160 }, (_, i) => [
        "gfx/map/tile" + i + ".dds",
        "HD" + i,
      ]),
    ),
  ),
});
add(
  "CK3",
  "Version",
  "Supported patch wildcard",
  { A: ck("Emblems", [], 'supported_version = "1.12.*"') },
  [],
  { version: "1.12.9" },
);
add(
  "CK3",
  "Version",
  "Older declaration is a check, no proven conflict",
  { A: ck("Legacy", [], 'supported_version = "1.10.*"') },
  [oracle("version", "A", /1\.10/, "Low")],
  { version: "1.12.9" },
);
add(
  "CK3",
  "Installation",
  "Truncated script block",
  {
    A: ck("Invalid", [], "", {
      "events/rupture.txt": "royal.01 = { immediate = { add_gold = 4 }",
    }),
  },
  [corrupt(/rupture\.txt|unclosed|unbalanced/i)],
);
add(
  "CK3",
  "Installation",
  "Unclosed descriptor dependencies",
  { A: { "descriptor.mod": 'name = "Bad"\ndependencies = { "Things"' } },
  [corrupt(/descriptor|unclosed|unbalanced/i)],
);
const x = (id, ini = "", file = "XComGame.ini", meta = "") => ({
  [id + ".XComMod"]: "[mod]\nTitle=" + id + "\n" + meta,
  ...(ini ? { ["Config/" + file]: ini } : {}),
});
const ini = (value, section = "XComGame.X2Item_DefaultWeapons") =>
  "[" + section + "]\n" + value;
const pair = (name, a, b, expected, opts) =>
  add(
    "WOTC",
    "Configuration",
    name,
    { A: x("Quartz", ini(a)), B: x("Marble", ini(b)) },
    expected,
    opts,
  );
const cls = (base, target, op = "+") =>
  ini(
    op +
      'ModClassOverrides=(BaseGameClass="' +
      base +
      '", ModClass="' +
      target +
      '")',
    "Engine.Engine",
  );
const cl = (name, a, b, expected, opts) =>
  add(
    "WOTC",
    "Classes",
    name,
    { A: x("Kit", a, "XComEngine.ini"), B: x("Band", b, "XComEngine.ini") },
    expected,
    opts,
  );
cl(
  "Different base classes",
  cls("Soldier", "Ranger"),
  cls("Engineer", "Tinker"),
);
cl(
  "Two replacements for one UI class",
  cls("UIPawn", "NewPawn"),
  cls("UIPawn", "OtherPawn"),
  [collide(/UIPawn/i, "A B", "High")],
);
cl(
  "Same replacement registered twice",
  cls("UIPawn", "NewPawn"),
  cls("UIPawn", "NewPawn"),
);
cl(
  "Inactive alternative class provider",
  cls("X2Ability", "NewAbility"),
  cls("X2Ability", "OtherAbility"),
  [],
  { active: ["A"] },
);
cl(
  "Remove an override before replacing it",
  cls("Loot", "CustomLoot"),
  cls("Loot", "CustomLoot", "-") + "\n" + cls("Loot", "Alternative"),
);
pair("Weapon tier additions coexist", "+Tiers=Plasma", "+Tiers=Gauss");
pair("Append unique identical template", "+Abilities=Run", "+Abilities=Run");
pair("Different scalar settings", "Damage=5", "Cost=8");
pair("Deliberately repeated array elements", ".Sounds=Flash", ".Sounds=Flash");
pair("Different weapon costs", "Cost=42", "Cost=5", [collide(/Cost/i)]);
pair(
  "Explicit array removal of earlier addition",
  "+Enemies=Viper",
  "-Enemies=Viper",
  [collide(/Enemies|Viper/i)],
);
pair("Clear list after additions", "+Loot=Box", "!Loot=ClearArray", [
  collide(/Loot/i),
]);
pair("Remove unrelated value", "+Loot=Coin", "-Loot=Medal");
add("WOTC", "Configuration", "Same key scoped to two soldier types", {
  A: x("Sniper", ini("Aim=80", "Sharpshooter")),
  B: x("Scout", ini("Aim=65", "Ranger")),
});
add(
  "WOTC",
  "Configuration",
  "Independent settings on one class across configs",
  {
    A: x("Icons", ini("Icon=Silver"), "XComUI.ini"),
    B: x("Rules", ini("Damage=12"), "XComGame.ini"),
  },
);
add(
  "WOTC",
  "Dependency",
  "Missing community framework declared via local manifest",
  { A: x("Power") },
  [oracle("absent", "A", /CoreLibrary/i, "High")],
  { rules: [["Power", "requires", "CoreLibrary"]] },
);
add(
  "WOTC",
  "Dependency",
  "Duplicate DLC identity across folders",
  { A: x("SameTitle"), B: x("SameTitle") },
  [oracle("duplicate", "A B", /duplicate|shared id|same id/i)],
);
add(
  "WOTC",
  "Dependency",
  "Disabled required expansion layer",
  { A: x("Signals"), B: x("CoreLib") },
  [dep("A", "B")],
  { rules: [["Signals", "requires", "CoreLib"]], active: ["A"] },
);
add(
  "WOTC",
  "Dependency",
  "Mutually exclusive overhaul rules",
  { A: x("Legacy"), B: x("Rebuilt") },
  [oracle("incompatible", "A B", /incompat|exclusive/i, "High")],
  { rules: [["Legacy", "incompatible", "Rebuilt"]] },
);
add(
  "WOTC",
  "Version",
  "Out of range framework version",
  { B: x("Provider", "", "", "Version=1.7.3"), A: x("Client") },
  [oracle("version", "A B", /2\.0|version|range/i)],
  { rules: [["Client", "requires", "Provider", ">=2.0.0"]] },
);
add("WOTC", "Configuration", "Many soldier templates in one INI", {
  ...Object.fromEntries(
    Array.from({ length: 100 }, (_, i) => [
      "M" + i,
      x("Pack" + i, ini("+Classes=Soldier" + i)),
    ]),
  ),
});
add(
  "WOTC",
  "Dependency",
  "Highlander RequiredMods list declares missing provider",
  { A: x("MyMod", ini('+RequiredMods="Toolkit"', "MyMod CHModDependency")) },
  [missing("A", /Toolkit/i)],
);
add(
  "WOTC",
  "Dependency",
  "DLC target explicitly requires expansion on base game",
  { A: x("Expand", "", "", "RequiresXPACK=true") },
  [oracle("absent", "A", /xpack|chosen|expansion|wotc/i, "High")],
  { wotc: false },
);
function rim(id, meta = "", files = {}) {
  return {
    "About/About.xml":
      "<ModMetaData><name>" +
      id +
      "</name><packageId>studio." +
      id +
      "</packageId>" +
      meta +
      "</ModMetaData>",
    ...files,
  };
}
const rimReq = (id) =>
  "<modDependencies><li><packageId>studio." +
  id +
  "</packageId></li></modDependencies>";
const rd = (name, mods, expected, opts) =>
  add("RimWorld", "Dependency", name, mods, expected, opts);
const defs = (name, val, type = "ThingDef") =>
  "<Defs><" +
  type +
  "><defName>" +
  name +
  "</defName><label>" +
  val +
  "</label></" +
  type +
  "></Defs>";
const rx = (id, xml) => rim(id, "", { ["Defs/" + id + ".xml"]: xml });
const rp = (id, op, val) =>
  rim(id, "", {
    ["Patches/" + id + ".xml"]:
      '<Patch><Operation Class="PatchOperation' +
      op +
      '"><xpath>Defs/ThingDef[defName="Steel"]/comps</xpath><value><li Class="' +
      val +
      '"/></value></Operation></Patch>',
  });
const rs = (name, a, b, expected, opts) =>
  add("RimWorld", "Definitions", name, { A: a, B: b }, expected, opts);
rd("Required package absent", { A: rim("combat", rimReq("framework")) }, [
  missing("A", /framework/i),
]);
rd(
  "Explicitly incompatible package IDs",
  {
    A: rim(
      "patch",
      "<incompatibleWith><li>studio.rework</li></incompatibleWith>",
    ),
    B: rim("rework"),
  },
  [oracle("incompatible", "A B", /incompat|exclusive/i, "High")],
);
rd(
  "Disable incompatible counterpart",
  {
    A: rim(
      "patch",
      "<incompatibleWith><li>studio.rework</li></incompatibleWith>",
    ),
    B: rim("rework"),
  },
  [],
  { active: ["A"] },
);
rd(
  "Before relationship inverted",
  {
    B: rim("hair"),
    A: rim("hats", "<loadBefore><li>studio.hair</li></loadBefore>"),
  },
  [badOrder("A B")],
);
rd("Later priority when target is absent is advisory", {
  A: rim("hats", "<loadAfter><li>studio.hair</li></loadAfter>"),
});
rd(
  "RimWorld partial dependency chain",
  { A: rim("core", rimReq("lib")), B: rim("skin", rimReq("core")) },
  [missing("A", /studio\.lib/i)],
);
rd("Mixed case package reference", {
  A: rim("items"),
  B: rim("gear", rimReq("ITEMS")),
});
rd("Ambiguous active package ID", { A: rim("fix"), B: rim("fix") }, [
  oracle("duplicate", "A B", /duplicate|shared id|same id/i),
]);
rs(
  "Competing ThingDefs",
  rx("coal", defs("Coal", "Ash")),
  rx("wood", defs("Coal", "Fuel")),
  [collide(/Coal/i)],
);
rs(
  "DefName in two distinct Def types",
  rx("refine", defs("Metal", "Bar")),
  rx("skill", defs("Metal", "Refining", "SkillDef")),
);
rs(
  "Distinct patch additions",
  rp("nutrition", "Add", "Nutrition"),
  rp("skin", "Add", "Colour"),
);
rs(
  "Two replace operations targeting one XPath",
  rp("nutrition", "Replace", "Nutrition"),
  rp("skin", "Replace", "Colour"),
  [collide(/xpath|comps|Steel|patch/i)],
);
rs(
  "Inactive game version does not supply defs",
  rim("old", "", { "1.4/Defs/one.xml": defs("Widget", "Old") }),
  rim("new", "", { "1.5/Defs/two.xml": defs("Widget", "New") }),
  [],
  { version: "1.5.4104" },
);
add(
  "RimWorld",
  "Installation",
  "Malformed About XML",
  {
    A: {
      "About/About.xml": "<ModMetaData><packageId>corp.missing</ModMetaData>",
    },
  },
  [corrupt(/About|invalid XML/i)],
);
function plugin(...masters) {
  let header = Buffer.alloc(24);
  header.write("TES4");
  let body = Buffer.concat(
    masters.map((m) => {
      let b = Buffer.alloc(7 + m.length);
      b.write("MAST");
      b.writeUInt16LE(m.length + 1, 4);
      b.write(m, 6);
      return b;
    }),
  );
  header.writeUInt32LE(body.length, 4);
  return Buffer.concat([header, body]);
}
const sk = (name, mods, expected, opts) =>
  add("Skyrim", "Dependency", name, mods, expected, opts);
sk("Master not installed", { "River.esp": plugin("Fish.esm") }, [
  missing("River.esp", /Fish\.esm/i),
]);
sk(
  "Master present but manually disabled",
  { "River.esp": plugin("Fish.esm"), "Fish.esm": plugin() },
  [dep("River.esp", "Fish.esm")],
  { active: ["River.esp"] },
);
sk("Plugin depends on earlier plugin", {
  "Travel.esp": plugin(),
  "Signs.esp": plugin("TRAVEL.esp"),
});
sk(
  "Patch above one parent",
  {
    "Homes.esp": plugin(),
    "Bridge.esp": plugin("Homes.esp", "Town.esp"),
    "Town.esp": plugin(),
  },
  [badOrder("Town.esp Bridge.esp")],
);
add(
  "Skyrim",
  "Installation",
  "Damaged TES4 signature",
  { "Smoke.esp": Buffer.from("NotTES4") },
  [corrupt(/header|TES4|Smoke\.esp/i, "Smoke.esp")],
);
add(
  "Fallout4",
  "Dependency",
  "Two absent masters in one header",
  { "Ammo.esp": plugin("Red.esm", "Steel.esm") },
  [missing("Ammo.esp", /Red\.esm/i), missing("Ammo.esp", /Steel\.esm/i)],
);
add("Fallout4", "Dependency", "Light master loaded first", {
  "Items.esl": plugin(),
  "Loot.esp": plugin("Items.esl"),
});
const moduleXml = (id, deps = "") => ({
  "SubModule.xml":
    '<Module><Name value="' +
    id +
    '"/><Id value="' +
    id +
    '"/><Version value="v1.1.0"/><DependedModules>' +
    deps +
    "</DependedModules></Module>",
});
const banner = (name, mods, expected, opts) =>
  add("Bannerlord", "Dependency", name, mods, expected, opts);
banner("Optional library absent", {
  A: moduleXml("Shoes", '<DependedModule Id="Horses" Optional="true"/>'),
});
banner(
  "Missing module ID",
  { A: moduleXml("Axes", '<DependedModule Id="Weapons"/>') },
  [missing("A", /Weapons/i)],
);
banner(
  "Hard module cycle",
  {
    A: moduleXml("Bows", '<DependedModule Id="Strings"/>'),
    B: moduleXml("Strings", '<DependedModule Id="Bows"/>'),
  },
  [oracle("cycle", "A B", /cycl|circular/i, "High")],
);
banner("Module ID resolves despite different folder", {
  Utilities: moduleXml("Arms"),
  A: moduleXml("Spears", '<DependedModule Id="Arms"/>'),
});
const zom = (name, mods, expected, opts) =>
  add("Zomboid", "Dependency", name, mods, expected, opts);
const pz = (id, req = "") => ({
  "mod.info":
    "name=" + id + " Stories\nid=" + id + (req ? "\nrequire=" + req : ""),
});
zom(
  "Missing comma-separated library",
  { A: pz("Vehicles"), B: pz("Tires", "Vehicles,Parts") },
  [missing("B", /Parts/i)],
);
zom(
  "Installed framework not selected",
  { A: pz("Decor", "WorkshopTools"), B: pz("WorkshopTools") },
  [dep("A", "B")],
  { active: ["A"] },
);
zom("Installation folders unrelated to IDs", {
  A: pz("Dress"),
  B: pz("Cape"),
  C: pz("Crown", "Dress,Cape"),
});
zom("Self dependency", { A: pz("WorkshopTools", "WorkshopTools") }, [
  oracle("cycle", "A", /cycl|circular|self/i, "High"),
]);
add("Gates", "Files", "Two kits reference distinct unit files", {
  A: { "mod.info": '{name "Army"}', "resource/a.def": '{entity "jeep"}' },
  B: { "mod.info": '{name "Naval"}', "resource/b.def": '{entity "boat"}' },
});
add(
  "Gates",
  "Installation",
  "Corrupt ZIP-shaped resource package",
  { A: { "mod.info": '{name "Kit"}', "resource.pak": "PK\x03\x04" } },
  [corrupt(/archive|pak|zip|end of central/i)],
);
const gen = (name, mods, expected, opts) =>
  add("Generic", "Files", name, mods, expected, opts);
gen("Shared equal hashes under differently cased paths", {
  A: { "Assets/X.dds": "equal" },
  B: { "assets/x.dds": "equal" },
});
gen("Unrelated registries in different directories", {
  A: { "units/index.json": '{"id":"a"}' },
  B: { "weapons/index.json": '{"id":"b"}' },
});
gen(
  "Disabled copy with opposing defaults",
  {
    A: { "data/settings.ini": "[System]\nLimit=6" },
    B: { "data/settings.ini": "[System]\nLimit=4" },
  },
  [],
  { active: ["B"] },
);
gen(
  "Local explicit incompatibility independent of filenames",
  { A: { "A.asset": "A" }, B: { "B.asset": "B" } },
  [oracle("incompatible", "A B", /incompat|exclusive/i, "High")],
  { rules: [["A", "incompatible", "B"]] },
);
gen("Unrelated readme text", {
  A: { "README.md": "original author" },
  B: { "README.md": "patch author" },
});
gen("Inert multi-provider same shared binary", {
  A: { "x.bin": "abc" },
  B: { "x.bin": "abc" },
  C: { "x.bin": "abc" },
});
const broken = (name, files, re) =>
  add("Generic", "Installation", name, { A: files }, [corrupt(re)]);
broken(
  "Malformed JSON asset",
  { "data/item.json": '{"a":' },
  /item\.json|JSON/i,
);
broken(
  "Truncated central directory",
  { "broken.zip": "PK\x03\x04garbage" },
  /broken.zip|archive|end of central/i,
);
broken(
  "Broken structured VDF",
  { "db/v.vdf": '"root" { "id" "x"' },
  /vdf|keyvalues/i,
);
broken(
  "Zero-byte module binary",
  { "engine.dll": "" },
  /empty|engine\.dll|zero.byte/i,
);
broken(
  "Hostile XML document type",
  { "x.xml": '<!DOCTYPE root [<!ENTITY x "text">]><root>&x;</root>' },
  /XML|DOCTYPE/i,
);
broken(
  "Malformed YAML sequence",
  { "items.yaml": "- abc: [broken" },
  /yaml|sequence/i,
);
function log(game, name, mods, text, owners = [], opts = {}) {
  add(
    game,
    "Logs",
    name,
    mods,
    owners.map((owner) => ({ kind: "association", ids: [owner] })),
    { log: text, ...opts },
  );
}
log(
  "CK3",
  "Repeated event ID with changing timestamp",
  { A: evt("Tournament", 174, "add_gold = 10") },
  "[11:02:00] Error: invalid event target in crown.174\n[11:03:00] Error: invalid event target in crown.174",
  ["A"],
  { repeats: 2 },
);
log(
  "CK3",
  "Trigger absent without known provider",
  { A: ck("Events") },
  "Script error: Could not find scripted trigger has_lance_trigger",
);
log(
  "CK3",
  "Missing shader cites texture path",
  { A: ck("Forests", [], "", { "gfx/green/pine.dds": "data" }) },
  "Shader compilation failed for gfx/green/pine.dds",
  ["A"],
);
log(
  "CK3",
  "Matching event exclusively in disabled package",
  { A: evt("Disabled", 199, "add_gold = 1"), B: ck("Other") },
  "Exception running crown.199",
  [],
  { active: ["B"] },
);
log(
  "CK3",
  "Ambiguous missing alias has no provider",
  { A: ck("Rivers") },
  "Error: alias river_node not found\nError: failed glow animation",
);
log(
  "CK3",
  "Context switch cites exact scripted effect",
  {
    A: txt("scripted_effects", "royal_birth_effect", "add_gold = 10", "Birth"),
  },
  "Invalid context switch in royal_birth_effect",
  ["A"],
);
log(
  "CK3",
  "Exception after death does not establish attribution",
  { A: ck("Knights") },
  "Character death recorded\nException: access violation reading address 0xff1122",
);
log(
  "WOTC",
  "Successful plugin load is not an error",
  { A: { ...x("Interfaces"), "Binaries/Panel.dll": "fake" } },
  "Log: Successfully loaded Panel.dll",
  [],
  { noGroups: true },
);
log(
  "WOTC",
  "Explicit mod name in error",
  { A: x("Signals") },
  "Error: Signals rejected template SignalBomb",
  ["A"],
);
log(
  "Skyrim",
  "Missing master mentions dependent plugin",
  { "Amber.esp": plugin("Emerald.esm") },
  "Error: missing master Emerald.esm required by Amber.esp",
  ["Amber.esp"],
);
log(
  "RimWorld",
  "Package ID in Harmony warning",
  { A: rim("tavern") },
  "Harmony warning: failed to patch method for studio.tavern",
  ["A"],
);
log(
  "RimWorld",
  "Missing XML definition referenced by exact owner",
  { A: rx("crystals", defs("IceCrystal", "Ice")) },
  "Exception in ThingDef IceCrystal",
  ["A"],
);
log(
  "Zomboid",
  "Fatal exception unrelated to installed content",
  { A: pz("Riverboat") },
  "Fatal error: out of memory",
);
log(
  "Bannerlord",
  "Display name cited by module loader",
  { A: moduleXml("Blue Army") },
  "Exception in Blue Army module",
  ["A"],
);
log(
  "Generic",
  "Silently loaded metadata does not implicate provider",
  { A: { "system.json": '{"Mode":"ok"}' } },
  "Info: Prefetched system.json",
  [],
  { noGroups: true },
);
log(
  "Generic",
  "Path matching beats same basename",
  { A: { "data/icons/hero.dds": "a" }, B: { "data/background/hero.dds": "b" } },
  "Error: missing data/icons/hero.dds",
  ["A"],
);
// Unsupported, not counted as true negatives or silently omitted.
add("Skyrim", "Records", "Different form IDs inside BSA archives", {}, [], {
  unknown: "BSA and record parser required",
});
add(
  "WOTC",
  "Runtime",
  "Two packages generate the same runtime template",
  {},
  [],
  { unknown: "Runtime script execution prohibited" },
);
add("CK3", "Saves", "Compressed save linked to retired conversion", {}, [], {
  unknown: "Compressed CK3 save needs unsupported decompression or decoding",
});
const holdout = cases.length;
// Held apart from development runs. Expectations use different structures and failure combinations.
cd(
  "Second parent dependency disabled under a bridge",
  {
    C: ck("Core"),
    A: ck("Pikes", ["Core"]),
    B: ck("Shields"),
    P: ck("Guard", ["Pikes", "Shields"]),
  },
  [dep("P", "B")],
  { active: ["C", "A", "P"] },
);
c("Scoped character trait assigned at event time", {
  A: evt("Province", 777, "root = { add_trait = valiant }"),
  B: trait("Hero", "valiant"),
});
c(
  "Competing inherited trait value",
  {
    A: trait("Oath", "brave_oath", "intrigue = 10"),
    B: trait("Treachery", "brave_oath", "intrigue = -10"),
  },
  [collide(/brave_oath/i)],
);
rd(
  "Missing two independent frameworks",
  {
    A: rim(
      "machinery",
      "<modDependencies><li><packageId>studio.wood</packageId></li><li><packageId>studio.iron</packageId></li></modDependencies>",
    ),
  },
  [missing("A", /studio\.wood/i), missing("A", /studio\.iron/i)],
);
rs(
  "Same def type in disjoint item registries",
  rx("grain", defs("Corn", "Crop")),
  rx("sand", defs("Granite", "Stone")),
);
cl(
  "Case variant base class",
  cls("UnitPanel", "WidePanel"),
  cls("unitpanel", "NarrowPanel"),
  [collide(/UnitPanel/i, "A B", "High")],
);
pair(
  "Mixed new scalar and array in one section",
  "Barrel=Short",
  "+Attachments=Scope",
);
zom(
  "One expansion deactivated while library present",
  {
    A: pz("Chemistry"),
    B: pz("Cooking", "Chemistry"),
    C: pz("Potions", "Cooking"),
  },
  [dep("C", "B")],
  { active: ["A", "C"] },
);
banner("Mixed required and optional modules", {
  B: moduleXml("Base"),
  A: moduleXml(
    "Traders",
    '<DependedModule Id="Base"/><DependedModule Id="Ships" Optional="true"/>',
  ),
});
log(
  "CK3",
  "Referenced culture definition",
  {
    A: txt("culture/cultures", "coastal_north", "color = { 1 2 3 }", "Culture"),
  },
  "Failed to fetch culture coastal_north",
  ["A"],
);
log(
  "Generic",
  "Names that are substrings are insufficient",
  { Logger: { "icon.png": "gray" } },
  "Exception in RemoteLoggerService",
);
add(
  "Fallout4",
  "Installation",
  "Truncated TES4 record body",
  { "Drops.esp": plugin("Rewards.esm").subarray(0, 31) },
  [corrupt(/Drops\.esp|TES4|truncat/i, "Drops.esp")],
);
module.exports = { games, cases, holdout };
