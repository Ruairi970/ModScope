// Cross-checks ModScope's Clausewitz parser (core/formats.js script()) against
// jomini (github.com/rakaly/jomini, MIT), an independent parser for Paradox
// script. Both must find the same keys in the same order at every depth. jomini
// is a dev dependency only: the app never loads it.
const test = require("node:test"),
  assert = require("node:assert/strict");
const { script } = require("../core/formats");

const SAMPLES = {
  event: `namespace = royal
royal.101 = {
	type = character_event
	title = royal.101.t # a comment
	trigger = {
		is_adult = yes
		age >= 16
		NOT = { has_trait = "absent_trait" }
		any_child = { count >= 2 is_alive = yes }
	}
	immediate = { add_gold = -50 set_variable = { name = v value = 1 } }
	option = { name = royal.101.a ai_chance = { base = 10 } }
}`,
  title: `e_test = {
	color = hsv { 0.55 0.8 0.6 }
	color2 = rgb { 10 20 30 }
	capital = c_test
	k_part = { color = { 200 100 50 } definite_form = yes }
}`,
  culture: `culture_x = {
	ethos = ethos_bellicose
	traditions = { tradition_a tradition_b }
	name_list = name_list_x
	coa_gfx = { western_coa_gfx }
	"quoted key" = "a value with spaces"
}`,
  values: `@cost = 50
my_value = { value = @cost multiply = 2 min = 1 }
check = { var:foo ?= 3 scope:actor != scope:recipient }
dated = { 1066.1.1 = { holder = 42 } 1100.6.15 = { holder = 0 } }`,
  defines: `NGame = { START_DATE = "867.1.1" END_DATE = "1453.1.1" }
NCharacter = { MAX_AGE = 100 CHILD_AGE = { 0 3 6 } }`,
  onaction: `on_birth_child = {
	events = { royal.101 royal.102 }
	on_actions = { on_x on_y }
	effect = { if = { limit = { always = yes } add_prestige = 10 } else = { add_piety = 5 } }
}`,
};

let jomini;
test.before(async () => {
  jomini = await require("jomini").Jomini.initialize();
});

// Keys at every depth, in order, for each parser.
function ours(items, out = [], path = "") {
  for (const x of items) {
    const at = x.k ? path + "/" + x.k.toLowerCase() : path;
    if (x.k) out.push(at);
    if (Array.isArray(x.v)) ours(x.v, out, at);
  }
  return out;
}
function theirs(v, out = [], path = "") {
  if (Array.isArray(v)) return out;
  if (v && typeof v === "object") {
    if (v.type === "obj")
      for (const [k, x] of v.val) {
        const at = path + "/" + String(k).toLowerCase();
        out.push(at);
        theirs(x, out, at);
      }
    else if (v.type === "array") for (const x of v.val) theirs(x, out, path);
    // An operator ({ GREATER_THAN: 3 }) or a tag ({ hsv: [...] }) wraps a value.
    else for (const x of Object.values(v)) theirs(x, out, path);
  }
  return out;
}
const parseJomini = (t) =>
  JSON.parse(
    jomini.parseText(Buffer.from(t), { encoding: "utf8" }, (q) =>
      q.json({ duplicateKeyMode: "key-value-pairs" }),
    ),
  );

for (const [name, text] of Object.entries(SAMPLES))
  test("ModScope and jomini read the same keys • " + name, () => {
    assert.deepEqual(ours(script(text)), theirs(parseJomini(text)));
  });

// A list that mixes bare values and keyed entries (on_action event lists with a
// delay) is where the two differ: jomini reads it as an array and drops the
// "delay" key, which the game uses. ModScope keeps it.
test("mixed event lists keep their delay key", () => {
  const text =
    "on_x = { events = { royal.101 delay = { days = 5 } royal.102 } }";
  assert.ok(ours(script(text)).includes("/on_x/events/delay/days"));
  assert.ok(!theirs(parseJomini(text)).includes("/on_x/events/delay"));
});

test("tagged colour blocks are one value with the tag kept", () => {
  const [color] = script("color = hsv { 0.1 0.2 0.3 }");
  assert.equal(color.tag, "hsv");
  assert.deepEqual(
    color.v.map((x) => x.v),
    ["0.1", "0.2", "0.3"],
  );
  assert.equal(script("color = rgb")[0].tag, undefined);
});

test("both parsers handle a large file", () => {
  const big = SAMPLES.event
    .repeat(400)
    .replace(/royal\.101 =/g, (m, i) => m.replace("101", String(i)));
  let t = Date.now();
  const a = ours(script(big));
  const ms = Date.now() - t;
  t = Date.now();
  const b = theirs(parseJomini(big));
  console.log(
    `# ${big.length.toLocaleString()} chars: ModScope ${ms} ms, jomini ${Date.now() - t} ms`,
  );
  assert.deepEqual(a, b);
});
