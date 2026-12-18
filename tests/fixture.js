const fs = require("fs"),
  p = require("path"),
  { join: j } = p;
function fixture() {
  let root = fs.mkdtempSync(j(require("os").tmpdir(), "ms-")),
    lib = j(root, "Second/steamapps"),
    dir = j(lib, "common/CK3"),
    user = j(root, "user"),
    content = j(lib, "workshop/content/1158310");
  function put(path, t) {
    fs.mkdirSync(p.dirname(path), { recursive: true });
    fs.writeFileSync(path, t);
  }
  put(
    j(root, "steamapps/libraryfolders.vdf"),
    '"libraryfolders" { "0" { "path" "' +
      root +
      '" } "1" { "path" "' +
      j(root, "Second") +
      '" "apps" {"1158310" "123"}}}',
  );
  put(
    j(lib, "appmanifest_1158310.acf"),
    '"AppState" { "appid" "1158310" "name" "Test Kingdom" "installdir" "CK3" "buildid" "42" }',
  );
  put(
    j(lib, "workshop/appworkshop_1158310.acf"),
    '"AppWorkshop" {"WorkshopItemsInstalled" {"1" {"timeupdated" "123"} "9" {}}}',
  );
  put(j(dir, "game/common/a.txt"), "test = 3");
  for (let id of ["1", "2", "3"]) {
    let d = j(content, id);
    put(
      j(d, "descriptor.mod"),
      'name="Kingdom ' +
        id +
        '"\nremote_file_id="' +
        id +
        '"\n' +
        (id === "2"
          ? 'dependencies={ "Kingdom 1" }\nreplace_path="common"'
          : ""),
    );
    put(j(d, "common/a.txt"), "test = " + id);
    put(j(d, "common/same.ini"), "[Section]\na=1");
    put(
      j(d, "events", id + ".txt"),
      "royal.101 = { trait = absent_trait value = " + id + " }",
    );
  }
  put(
    j(user, "dlc_load.json"),
    JSON.stringify({
      enabled_mods: ["mod/ugc_2.mod", "mod/ugc_1.mod", "mod/ugc_3.mod"],
    }),
  );
  let log = j(user, "logs/error.log");
  put(log, "[11:00:01] error royal.101\n[11:00:02] error royal.101\n");
  return {
    root,
    lib,
    dir,
    user,
    content,
    put,
    log,
    db: j(root, "index.db"),
    g: { id: "1158310", name: "Test Kingdom", lib, dir, user },
  };
}
module.exports = fixture;
