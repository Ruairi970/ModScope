const { execFileSync } = require("node:child_process");
const files = require("node:fs")
  .readdirSync(".", { recursive: true })
  .filter(
    (f) =>
      f.endsWith(".js") &&
      !f
        .split(/[\\/]/)
        .some((d) => ["dist", "node_modules", "Release", "obj"].includes(d)),
  );
for (const file of files)
  execFileSync(process.execPath, ["--check", file], { stdio: "inherit" });
console.log("Syntax verified for " + files.length + " JavaScript files.");
execFileSync(
  process.execPath,
  [
    require.resolve("prettier/bin/prettier.cjs"),
    "--check",
    ...files,
    "ui/style.css",
    "ui/index.html",
  ],
  { stdio: "inherit" },
);
