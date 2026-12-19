// Read CK3 text the way the game does, and say how it must be written.
// Script and localisation files are UTF-8; the game expects a byte order mark
// (BOM) on localisation and on most script files [tiger pdxfile.rs
// PdxFile::read "Expected UTF-8 BOM encoding"; wiki Modding: localisation
// "must be saved with UTF-8 + BOM"]. Title, province and culture history are
// read as UTF-8 when they start with a BOM and as Windows-1252 otherwise
// [tiger pdxfile.rs read_detect_encoding]. A file ModScope writes is always
// UTF-8 with a BOM, which every one of those readers accepts.
const fs = require("fs");
const { precedence } = require("./ck3rules");

const BOM = Buffer.from([0xef, 0xbb, 0xbf]);
const utf8 = new TextDecoder("utf-8", { fatal: true });
let cp1252;
try {
  cp1252 = new TextDecoder("windows-1252");
} catch {
  cp1252 = null;
}
// Decode one file's bytes. Throws when the bytes are not what the game reads
// for this folder, rather than guessing.
function decode(buf, path) {
  let bom = buf.length >= 3 && buf.subarray(0, 3).equals(BOM);
  let body = bom ? buf.subarray(3) : buf;
  try {
    return { text: utf8.decode(body), bom, encoding: "utf-8" };
  } catch {
    if (!bom && precedence(path).encoding === "detect" && cp1252)
      return { text: cp1252.decode(body), bom, encoding: "windows-1252" };
    throw Error("Not valid UTF-8: " + path);
  }
}
function readText(file, path, max = 4194304) {
  let st = fs.statSync(file);
  if (!st.isFile() || st.size > max)
    throw Error("Not a regular file or too large to merge: " + file);
  return decode(fs.readFileSync(file), path);
}
// Problems with bytes ModScope wrote, for the output checks.
function problems(buf, path) {
  let out = [];
  let bom = buf.length >= 3 && buf.subarray(0, 3).equals(BOM);
  try {
    utf8.decode(bom ? buf.subarray(3) : buf);
  } catch {
    out.push("not valid UTF-8");
  }
  if (/\.(txt|yml)$/.test(path) && path !== "descriptor.mod" && !bom)
    out.push("no UTF-8 byte order mark");
  if (bom && buf.subarray(3, 6).equals(BOM)) out.push("two byte order marks");
  return out;
}
module.exports = { decode, readText, problems, BOM };
