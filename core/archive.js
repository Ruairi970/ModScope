const zip = require("yauzl");
function inspect(file, callback) {
  return new Promise((resolve, reject) => {
    zip.open(file, { lazyEntries: true, strictFileNames: true }, (err, z) => {
      if (err) return reject(err);
      function fail(e) {
        z.close();
        reject(e);
      }
      let size = 0,
        n = 0;
      z.on("error", fail)
        .on("end", resolve)
        .on("entry", (e) => {
          if (
            ++n > 10000 ||
            (size += e.uncompressedSize) > 134217728 ||
            e.uncompressedSize > 16777216 ||
            e.isEncrypted() ||
            e.uncompressedSize > Math.max(1024, e.compressedSize * 200)
          )
            return fail(Error("Archive limit or encryption"));
          if (e.fileName.endsWith("/")) return z.readEntry();
          z.openReadStream(e, (err, s) => {
            if (err) return fail(err);
            let chunks = [],
              count = 0;
            s.on("error", fail)
              .on("data", (b) => {
                if ((count += b.length) > e.uncompressedSize)
                  s.destroy(Error("Size mismatch"));
                else chunks.push(b);
              })
              .on("end", () => {
                try {
                  const b = Buffer.concat(chunks);
                  if (
                    b.length !== e.uncompressedSize ||
                    require("node:zlib").crc32(b) !== e.crc32
                  )
                    throw Error(
                      "Archive entry failed checksum or size validation",
                    );
                  callback(e.fileName, b);
                  z.readEntry();
                } catch (err) {
                  fail(err);
                }
              });
          });
        });
      z.readEntry();
    });
  });
}
module.exports = inspect;
