// One-shot SHA-256 as hex. crypto.hash (Node 21.7+) skips the Hash object and is
// several times faster for the many short strings hashed during a scan.
const crypto = require("node:crypto");
const sha256 = crypto.hash
  ? (x) => crypto.hash("sha256", x, "hex")
  : (x) => crypto.createHash("sha256").update(x).digest("hex");
module.exports = sha256;
