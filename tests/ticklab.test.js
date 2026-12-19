const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("fs"),
  os = require("os"),
  crypto = require("crypto"),
  { join: j, dirname } = require("path");
const { ticklab } = require("../core/optimise/ticklab"),
  { patterns } = require("../core/optimise/ticklab/patterns"),
  { attribute, rank } = require("../core/optimise/ticklab/attribute"),
  bench = require("../core/optimise/ticklab/bench"),
  { readSettings } = require("../core/optimise/ticklab/settings");

function tree(files) {
  const root = fs.mkdtempSync(j(os.tmpdir(), "ms-tick-"));
  for (const [path, text] of Object.entries(files)) {
    fs.mkdirSync(dirname(j(root, path)), { recursive: true });
    fs.writeFileSync(j(root, path), text);
  }
  return root;
}
function state(root) {
  const out = [];
  (function walk(d) {
    for (const n of fs.readdirSync(d).sort()) {
      const f = j(d, n),
        s = fs.lstatSync(f);
      if (s.isDirectory()) walk(f);
      else
        out.push([
          f,
          s.size,
          s.mtimeMs,
          crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex"),
        ]);
    }
  })(root);
  return JSON.stringify(out);
}
const mod = (name, path, extra = {}) => ({
  name,
  id: name,
  path,
  enabled: true,
  ...extra,
});
const of = (r, rule) => r.hits.filter((h) => h.rule === rule);

// A small mod list shaped like the suspects found on the test PC.
function fixture() {
  const guards = tree({
    "common/on_action/guard_on_actions.txt": `
quarterly_playable_pulse = {
	events = {
		agot_guard_positions.3008
		delay = { days = 5 }
		agot_guard_positions.3011
	}
	random_events = {
		chance_of_no_event = 50
		100 = agot_guard_positions.3020
		0 = 0
	}
}`,
    "events/guard_events.txt": `
namespace = agot_guard_positions
agot_guard_positions.3008 = {
	hidden = yes
	immediate = {
		every_living_character = {
			limit = { is_ruler = yes }
			add_gold = 1
		}
	}
}
agot_guard_positions.3011 = {
	hidden = yes
	trigger = { is_adult = yes }
	immediate = { guard_rotate_effect = yes }
}
agot_guard_positions.3020 = {
	hidden = yes
	immediate = {
		random_living_character = {
			limit = { is_ruler = yes }
			add_prestige = 1
		}
	}
}`,
    "common/scripted_effects/guard_effects.txt": `
guard_rotate_effect = {
	every_living_character = {
		if = {
			limit = { is_adult = yes }
			add_piety = 1
		}
	}
}`,
  });
  const relics = tree({
    "events/relic_events.txt": `
namespace = relic
relic.1 = {
	hidden = yes
	immediate = {
		every_living_character = {
			limit = { is_ruler = yes is_adult = yes }
			every_living_character = { add_gold = 1 }
		}
		trigger_event = { id = relic.1 days = 7 }
	}
}
relic.2 = {
	hidden = yes
	trigger = { always = yes }
	immediate = { relic_poll_effect = yes }
}
relic.3 = {
	hidden = yes
	immediate = { trigger_event = { id = relic.3 years = 1 } }
}
relic.4 = {
	hidden = yes
	immediate = {
		every_ruler = { add_gold = 1 }
		every_vassal = { if = { limit = { is_adult = yes } add_gold = 1 } }
	}
}`,
    "common/scripted_effects/relic_effects.txt": `
relic_poll_effect = {
	trigger_event = { id = relic.2 days = { 3 10 } }
}`,
    "common/game_rules/relic_rules.txt": `
relic_population_rule = {
	default = relic_population_normal
	relic_population_normal = { }
	relic_population_low = { }
}
relic_unrelated_rule = { default = a a = { } }`,
  });
  // Later mod overrides guard event 3008 with a cheap version (last wins).
  const fix = tree({
    "events/zz_guard_fix.txt": `
agot_guard_positions.3008 = {
	hidden = yes
	immediate = { add_gold = 1 }
}`,
    "common/on_action/guard_on_actions_extra.txt": `
quarterly_playable_pulse = { events = { relic.4 } }`,
  });
  // A broken file must not stop the scan.
  const broken = tree({ "events/broken.txt": "a = { b = { " });
  return {
    roots: [guards, relics, fix, broken],
    mods: [
      mod("Royal Guards", guards),
      mod("Chronicle of Lost Relics", relics),
      mod("Guard Fix", fix),
      mod("Broken", broken),
      mod(
        "Disabled",
        tree({
          "events/x.txt":
            "x.1 = { immediate = { every_living_character = { } } }",
        }),
        { enabled: false },
      ),
    ],
  };
}

test("static scan finds each pattern and respects load order", () => {
  const { mods } = fixture();
  const r = patterns(mods, null);
  const g = of(r, "global-iterator");
  // 3008 is overridden by Guard Fix, so its loop is not effective.
  assert.ok(!g.some((h) => h.object.name === "agot_guard_positions.3008"));
  assert.ok(g.some((h) => h.object.name === "agot_guard_positions.3020"));
  assert.ok(g.some((h) => h.object.name === "guard_rotate_effect"));
  // Disabled mod is not read.
  assert.ok(!g.some((h) => h.modName === "Disabled"));
  // Nested global loop in relic.1.
  const nested = g.find((h) => h.object.name === "relic.1" && h.nested === 2);
  assert.equal(nested.strength, "Strong");
  // every_ruler is a global list too, but weaker; every_vassal is not global.
  assert.equal(g.find((h) => h.object.name === "relic.4").strength, "Weak");
  assert.equal(g.filter((h) => h.object.name === "relic.4").length, 1);

  const n = of(r, "narrower-iterator");
  assert.ok(
    n.some(
      (h) =>
        h.object.name === "agot_guard_positions.3020" &&
        h.suggestion === "random_ruler" &&
        h.strength === "Strong",
    ),
  );
  assert.ok(
    n.some((h) => h.object.name === "relic.1" && h.strength === "Moderate"),
  );
  assert.ok(!n.some((h) => h.object.name === "guard_rotate_effect"));

  const f = of(r, "if-limit-in-iterator");
  assert.deepEqual(
    f.map((h) => h.object.name),
    ["guard_rotate_effect"],
  );

  const s = of(r, "self-refire");
  assert.ok(
    s.some(
      (h) =>
        h.object.name === "relic.1" && h.days === 7 && h.strength === "Strong",
    ),
  );
  assert.ok(
    s.some(
      (h) =>
        h.object.name === "relic.2" &&
        h.days === 3 &&
        h.strength === "Moderate",
    ),
  );
  assert.ok(
    !s.some((h) => h.object.name === "relic.3"),
    "a yearly refire is not a polling loop",
  );

  const p = of(r, "iterator-in-pulse");
  // 3011 -> guard_rotate_effect (guarded by the event trigger), 3020 via random_events, relic.4 via second on_action.
  const rot = p.find((h) => h.object.name === "guard_rotate_effect");
  assert.ok(rot.guarded);
  assert.deepEqual(rot.chain, [
    "quarterly_playable_pulse",
    "agot_guard_positions.3011",
    "guard_rotate_effect",
  ]);
  assert.ok(
    p.some(
      (h) =>
        h.object.name === "agot_guard_positions.3020" &&
        !h.guarded &&
        h.strength === "Strong",
    ),
  );
  assert.ok(p.some((h) => h.object.name === "relic.4"));
  assert.ok(!p.some((h) => h.object.name === "agot_guard_positions.3008"));

  const q = r.pulses.find((x) => x.pulse === "quarterly_playable_pulse");
  assert.deepEqual(
    q.hooks.map((x) => [x.name, x.count]),
    [
      ["Royal Guards", 3],
      ["Guard Fix", 1],
    ],
  );
  assert.ok(r.notes.some((x) => x.includes("broken.txt")));
  assert.deepEqual(
    r.rules.map((x) => x.name),
    ["relic_population_rule"],
  );
});

test("Tick Lab only reads: mod folders are unchanged", () => {
  const { mods, roots } = fixture();
  const before = roots.map(state);
  const r = ticklab({ mods, gameId: "1158310", time: 1 }, null, {});
  assert.deepEqual(roots.map(state), before);
  assert.ok(
    r.hits.every((h) => h.tone === "info"),
    "no profile, nothing is Fix first",
  );
  assert.ok(r.counts["iterator-in-pulse"] >= 3);
  assert.throws(() => ticklab({ mods, gameId: "268500" }, null, {}));
});

test("attribution: last-wins override across three mods, unmatched rows stay unknown", () => {
  const a = tree({
      "events/a.txt":
        "ev.1 = { immediate = { every_living_character = { } } }\nev.2 = { }",
    }),
    b = tree({ "events/b.txt": "ev.1 = { immediate = { } }" }),
    c = tree({
      "events/c.txt": "ev.1 = { immediate = { add_gold = 1 } }",
      "common/scripted_effects/e.txt": "c_effect = { }",
      "common/on_action/o.txt": "yearly_playable_pulse = { events = { ev.2 } }",
    }),
    a2 = tree({
      "common/on_action/o2.txt":
        "yearly_playable_pulse = { events = { ev.1 } }",
    });
  const mods = [mod("A", a), mod("B", b), mod("C", c), mod("A2", a2)];
  const scan = patterns(mods);
  const out = attribute(
    [
      { name: "ev.1", ms: "60", hits: 3 },
      { name: "scripted_effects:c_effect", ms: 20, hits: 0 },
      { name: "yearly_playable_pulse", ms: 10 },
      { name: "GameSystem::Economy", ms: 10, hits: 1 },
      { name: "ev.1", ms: 0, hits: 1 },
    ],
    scan.index,
    mods,
  );
  const ev = out.rows.find((r) => r.node === "ev.1");
  assert.equal(ev.modName, "C");
  assert.equal(ev.file, "events/c.txt");
  assert.deepEqual(ev.others.sort(), ["A", "B"]);
  assert.equal(ev.hits, 4);
  assert.equal(ev.msPerHit, 15);
  assert.equal(ev.share, 60);
  assert.equal(ev.kind, "event");
  assert.equal(
    out.rows.find((r) => r.node === "c_effect").kind,
    "scripted_effect",
  );
  const on = out.rows.find((r) => r.node === "yearly_playable_pulse");
  assert.equal(on.mod, null);
  assert.match(on.modName, /Combined \(2/);
  const unk = out.rows.find((r) => r.node === "GameSystem::Economy");
  assert.equal(unk.modName, "Game or unknown");
  assert.equal(unk.kind, "other");
  assert.equal(out.perMod[0].name, "C");
  assert.equal(out.perMod[0].ms, 80);
  // A's static hit sits in ev.1, but A's copy is overridden, so it is not ranked.
  const ranked = rank(scan.hits, out);
  assert.ok(ranked.every((h) => h.tone === "info"));
  // With the loop in the winning copy, it becomes Fix first.
  const c2 = tree({
    "events/c.txt": "ev.1 = { immediate = { every_living_character = { } } }",
  });
  const mods2 = [mod("A", a), mod("B", b), mod("C", c2)];
  const scan2 = patterns(mods2);
  const r2 = rank(
    scan2.hits,
    attribute([{ name: "ev.1", ms: 5 }], scan2.index, mods2),
  );
  assert.ok(r2.some((h) => h.object?.name === "ev.1" && h.tone === "warning"));
});

test("runtime errors that name a script file are kept and attributed", () => {
  const { mods } = fixture();
  const session = {
    time: 1,
    groups: [
      {
        key: "[effect.cpp:12]: Event script error in file: events/relic_events.txt line: 5",
        count: 2400,
        first: { file: "C:/x/logs/error.log" },
      },
      {
        key: "Texture missing gfx/a.dds",
        count: 900,
        first: { file: "C:/x/logs/error.log" },
      },
      {
        key: "events/relic_events.txt bad",
        count: 50,
        first: { file: "C:/x/logs/game.log" },
      },
    ],
  };
  const r = patterns(mods, session);
  const e = of(r, "runtime-error");
  assert.equal(e.length, 1);
  assert.equal(e[0].modName, "Chronicle of Lost Relics");
  assert.equal(e[0].line, 5);
  assert.equal(e[0].strength, "Strong");
});

test("bench: median, spread and verdict", () => {
  assert.equal(bench.median([3, 1, 2]), 2);
  assert.equal(bench.median([4, 1, 2, 3]), 2.5);
  assert.equal(bench.median([]), null);
  assert.equal(bench.spread([5, 9, 7]), 4);
  assert.equal(bench.daysPerMinute((1825 * 60) / 100), 100);
  assert.throws(() => bench.run({ seconds: 0 }));
  assert.throws(() => bench.run({ seconds: 10, avgMs: "x" }));
  const mk = (label, secs) =>
    secs.map((seconds) => bench.run({ label, seconds }, 1));
  // 1825 days: 1095 s = 100 d/min, 912.5 s = 120 d/min.
  const runs = [
    ...mk("baseline", [1095, 1080, 1110]),
    ...mk("autosave yearly", [912.5, 900, 925]),
  ];
  const s = bench.summarise(runs);
  assert.equal(s[0].medianSeconds, 1095);
  assert.equal(s[0].daysPerMinute, 100);
  const c = bench.compare(runs, "autosave yearly");
  assert.equal(c.verdict, "faster");
  assert.equal(c.percent, 20);
  const noisy = [
    ...mk("baseline", [1095, 700, 1500]),
    ...mk("x", [1000, 1001, 1002]),
  ];
  assert.equal(bench.compare(noisy, "x").verdict, "no clear difference");
  assert.equal(
    bench.compare(mk("baseline", [1, 2]), "x").verdict,
    "need more runs",
  );
});

test("settings: reads save keys as found, never writes", () => {
  const dir = tree({
    "pdx_settings.txt":
      '"System"={\n\t"autosave"={\n\t\tversion=0\n\t\tvalue="monthly"\n\t}\n\t"save_compression"={ enabled=no }\n}\n',
  });
  const before = state(dir);
  const s = readSettings(dir);
  assert.equal(s.found, true);
  assert.deepEqual(s.keys.autosave, [
    { key: "autosave", values: { version: "0", value: "monthly" } },
  ]);
  assert.equal(s.keys.compress[0].values.enabled, "no");
  assert.equal(s.keys.mapTable, undefined);
  assert.equal(state(dir), before);
  assert.equal(readSettings(null).found, false);
});
