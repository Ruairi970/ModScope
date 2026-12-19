# Scan speed and time-left estimates

Measured on 18 December 2026 in a 4-core Linux container with Node 22, using
`npm run bench:ck3`. The workload is synthetic: CK3-style trait, event and
localisation files plus one texture per group, with every tenth mod four times
larger. Real mod lists and disks differ, so treat these as relative figures.

## Scan time

| Mod list              | Files  | Before | After (4 cores) | After (1 thread) |
| --------------------- | ------ | ------ | --------------- | ---------------- |
| 150 mods, first scan  | 19,662 | 5.3 s  | 2.5 s           | 4.2 s            |
| 150 mods, repeat scan | 19,662 | 5.0 s  | 2.4 s           | 3.6 s            |
| 400 mods, first scan  | 52,412 | 19.7 s | 7.5 s           | 15.4 s           |
| 400 mods, repeat scan | 52,412 | 19.8 s | 7.4 s           | 14.8 s           |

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

| Point in scan                  | First scan (no history) | Later scans    |
| ------------------------------ | ----------------------- | -------------- |
| 25%                            | 9.0 s vs 5.5 s          | 7.0 s vs 5.7 s |
| 50%                            | 3.9 s vs 3.7 s          | 4.3 s vs 3.9 s |
| 75%                            | 2.1 s vs 1.8 s          | 1.9 s vs 1.8 s |
| Mean error after the first 10% | 11% of scan time        | 8–10%          |

The first scan on a PC starts high because code is still warming up; the app
shows "estimating time left" until 10% is done or 2 s have passed. Times are
rounded ("a few seconds left", "about 40 s left", "about 3 min left") so the
figure does not flicker. Backups, recoveries and log reading show time left
too, from bytes or files done so far.

## Handing a scan to the window (December 2026)

Measured with `npm run bench:ui` (`tests/bench-ui.js`): 128 CK3 mods with heavy
overlap (18,048 files, 5,668 findings, a 69 MB scan result), the real `ui/` in
headless Chromium with the desktop calls stubbed. Structured clone stands in for
one IPC hop; the real Electron hops are slower, but scale the same way.

| What                           | Before                 | After               |
| ------------------------------ | ---------------------- | ------------------- |
| Sent to the window             | 68.9 MB object         | 52.5 MB JSON string |
| One IPC hop (structured clone) | 601 ms                 | 119 ms              |
| Click to result on screen      | 1.45 s                 | 1.0 s               |
| Saving one checkbox            | 446 ms                 | 2 ms                |
| Startup: first draw            | after the whole record | 0.02 s              |
| Startup: scan on screen        | 0.39 s                 | 0.23 s              |
| Migrating an old record (once) | —                      | 0.5 s               |

What changed:

1. **Split storage.** Each game's IndexedDB record is stored as `scan:<dir>`,
   `history:<dir>`, `cases:<dir>`, `sessions:<dir>` and a small `ui:<dir>`.
   `persist(part, ...)` writes only what changed (by default `ui` and `cases`);
   the scan is written once per scan. Checkbox and select handlers use the
   debounced `persistSoon()`. The old single record is migrated on first load.
2. **Lookups stay in index.db.** The scan's owner and index tables (14 MB here,
   up to 18 MB) are kept in `index.db` (`core/store.js`). Log analysis and Tick
   Lab read them there; they no longer travel to the window and back.
3. **Strings over IPC.** The scan result crosses worker → main → window as one
   JSON string, which Electron moves about twice as fast as the object graph.
4. **Slim job payloads.** Log analysis sends only the References findings;
   Patch Builder's plan and status send only Files and Definitions findings;
   Backups & testing sends only the mod list.
5. **Investigations** keep `{ key, id, title, severity, ids }` per finding per
   scan (not whole findings), the first scan plus the last five, and the newest
   20 closed cases. "Initial configuration and evidence" shows a summary with an
   Export button instead of printing thousands of findings.
6. **Startup** draws from the stored settings and the `ui:` record first, then
   loads the scan, then looks for games in the background.

The remaining size is mostly `details` rows on findings (Phase 6 of the review).

## Package size and small jobs (December 2026)

- The Windows package keeps only the English Chromium locale packs (`en-US.pak`, `en-GB.pak`); the other 53 packs (about 46 MB unpacked) are dropped in `package.js`. The UI is English only, and Chromium falls back to en-US for any other system language. The installer removes the old `locales` folder on update.
- `worker.js` loads the diagnostics, scan and discovery modules only for the jobs that use them. Loading all three costs about 18 ms warm and 34 ms cold on Linux, so mod list, settings and build jobs now start that much sooner.
- asar packing was not tried: it needs a Windows cold-start measurement first.

