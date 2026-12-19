// Lean textures entry points used by worker.js. See docs/Lean-Textures.md.
const planner = require("./plan");
const plan = (s, progress) => planner.plan(s, { progress });
module.exports = { plan };
