const fs = require("fs"),
  p = require("path"),
  crypto = require("crypto");
const EXPORT_TYPES = ["html", "json", "md", "txt"];
// Decides the final file name for a path chosen in the save dialog. `appended` tells the
// caller that the OS dialog never saw this name, so it did not ask about overwriting.
function exportTarget(file, ext) {
  if (!EXPORT_TYPES.includes(ext)) throw Error("Unsupported export type.");
  if (typeof file !== "string" || !file) throw Error("No file chosen.");
  let ok = p.extname(file).slice(1).toLowerCase() === ext;
  return { file: ok ? file : file + "." + ext, appended: !ok };
}
// Writes next to the target, then renames over it, so an existing file is replaced only
// by a complete one. The OS dialog has already confirmed any overwrite.
function writeExport(file, ext, text, io = fs) {
  if (typeof text !== "string") throw Error("Nothing to export.");
  let target = exportTarget(file, ext).file,
    tmp = target + ".tmp-" + crypto.randomBytes(4).toString("hex");
  try {
    io.writeFileSync(tmp, text, { flag: "wx" });
    io.renameSync(tmp, target);
  } catch (e) {
    try {
      io.unlinkSync(tmp);
    } catch {}
    throw e;
  }
  return target;
}
module.exports = { EXPORT_TYPES, exportTarget, writeExport };
