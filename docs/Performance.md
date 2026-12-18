# Scan speed and time-left estimates

Measured on 18 December 2026 in a 4-core Linux container with Node 22, using
`npm run bench:ck3`. The workload is synthetic: CK3-style trait, event and
localisation files plus one texture per group, with every tenth mod four times
larger. Real mod lists and disks differ, so treat these as relative figures.

## Scan time

| Mod list | Files | Before | After (4 cores) | After (1 thread) |
| --- | --- | --- | --- | --- |
| 150 mods, first scan | 19,662 | 5.3 s | 2.5 s | 4.2 s |
| 150 mods, repeat scan | 19,662 | 5.0 s | 2.4 s | 3.6 s |
| 400 mods, first scan | 52,412 | 19.7 s | 7.5 s | 15.4 s |
| 400 mods, repeat scan | 52,412 | 19.8 s | 7.4 s | 14.8 s |

Binary-heavy lists with little script (`npm run performance`) are unchanged
within run-to-run noise, because threads are only started when there is at
least ~150 ms of parsing and hashing to share.

What changed:

1. **Parser.** `formats.script()` tokenises into flat arrays, checks operators
   with a set and strips quotes without regular expressions. CK3 definition
   values are serialised with native `JSON.stringify` and the line numbers
   removed afterwards, instead of a replacer callback on every key.
2. **Hashing.** Short strings use one-shot `crypto.hash` (`core/sha256.js`).
3. **Threads.** `core/scanwork.js` reads, hashes and parses files on up to six
   worker threads (one core is left for the window). The main thread still
   folds results strictly in file order, so findings, ownership, errors and
   their order are byte-identical to a single-threaded scan.
   `tests/speed.test.js` checks this on every `npm test`.

Repeat scans are not much faster than first scans: text files are always
re-read so an edit that keeps size and timestamps is still caught, and parsing
dominates. Caching parsed definitions between scans would help further but
would store roughly 100 MB per large list; left for later.

Memory: inline scans peak at the same level as before. With threads, each
worker has its own heap and results are buffered a few chunks ahead, so a
first scan of the 150-mod list peaked at about 580 MiB instead of 360 MiB.

## Time left

Before reading any file the scan now lists every mod's files, so it knows the
total. Work is counted in units of roughly a microsecond each: a fixed cost
per file plus bytes of text to parse and bytes of binary to hash (weights in
`core/estimate.js`, measured on the workload above). The rate is measured over
the most recent third of the run so thread start-up stops counting once it
passes, and the displayed figure is damped so a single slow moment does not
make it jump. After each scan the measured rate, analysis time and the time
the window needed to save and draw results are kept (in `index.db` and the
window's local storage) and seed the next scan's estimate from its first
second.

Accuracy on the 400-mod list, as estimated time left against actual time left:

| Point in scan | First scan (no history) | Later scans |
| --- | --- | --- |
| 25% | 9.0 s vs 5.5 s | 7.0 s vs 5.7 s |
| 50% | 3.9 s vs 3.7 s | 4.3 s vs 3.9 s |
| 75% | 2.1 s vs 1.8 s | 1.9 s vs 1.8 s |
| Mean error after the first 10% | 11% of scan time | 8–10% |

The first scan on a PC starts high because code is still warming up; the app
shows "estimating time left" until 10% is done or 2 s have passed. Times are
rounded ("a few seconds left", "about 40 s left", "about 3 min left") so the
figure does not flicker. Backups, recoveries and log reading show time left
too, from bytes or files done so far.
