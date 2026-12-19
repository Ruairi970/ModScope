// Whole mod list ck3-tiger check (core/patch/tiger.js playset()) with a fake
// ck3-tiger that prints JSON like the real one.
const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  { join: j } = require("node:path");
const tiger = require("../core/patch/tiger");

test("ck3-tiger on the whole list credits reports to each mod", async (ctx) => {
  const root = fs.mkdtempSync(j(os.tmpdir(), "ms-tiger-list-"));
  ctx.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const mods = ["a", "b", "c"].map((x) => {
    const path = j(root, x);
    fs.mkdirSync(path);
    fs.writeFileSync(j(path, "descriptor.mod"), 'name="' + x + '"');
    return { name: x.toUpperCase(), path };
  });
  const exe = j(root, "ck3-tiger");
  fs.writeFileSync(
    exe,
    "#!/usr/bin/env node\n" +
      "const fs=require('fs');const a=process.argv;const conf=fs.readFileSync(a[a.indexOf('--config')+1],'utf8');" +
      "const at=(p)=>[{path:'x.txt',fullpath:p,linenr:3}];const [A,B,C]=process.env.FAKE_DIRS.split('|');" +
      "if(!/show_loaded_mods = yes/.test(conf)||!conf.includes(A)||conf.includes(C+'/descriptor'))process.exit(1);" +
      "console.log(JSON.stringify([" +
      "{severity:'warning',key:'missing-localization',message:'m',locations:at(A+'/events/x.txt')}," +
      "{severity:'error',key:'missing-item',message:'e',locations:at(B+'/common/y.txt')}," +
      "{severity:'error',key:'missing-item',message:'e2',locations:at(B+'/common/z.txt')}," +
      "{severity:'tips',key:'tip',message:'t',locations:at('/game/common/v.txt')}]));",
  );
  fs.chmodSync(exe, 0o755);
  process.env.FAKE_DIRS = mods.map((m) => m.path).join("|");
  const r = await tiger.playset({ exe, game: null, mods });
  assert.equal(r.ok, true);
  assert.equal(r.checked, 3);
  assert.equal(r.total, 4);
  assert.equal(r.outside, 1);
  assert.deepEqual(
    r.mods.map((m) => [m.name, m.total]),
    [
      ["B", 2],
      ["A", 1],
    ],
  );
  assert.equal(r.mods[0].keys["missing-item"], 2);
  assert.equal(r.mods[0].reports[0].line, 3);
  const none = await tiger.playset({ exe: j(root, "nope"), mods });
  assert.equal(none.ok, false);
  assert.match(none.problem, /not found/);
  assert.equal((await tiger.playset({ exe, mods: [] })).ok, false);
});
