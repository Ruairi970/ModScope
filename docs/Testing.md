# Verification · ModScope 0.3

Run from the source folder with Node 24 and npm. The checked environment used Node 24.22.3 on Linux x64, Electron 41.10.7 and a virtual X display. Install dependencies with `npm ci`. Keep test-only launch flags out of normal operation.

| Command | Latest result and origin |
| --- | --- |
| `npm run check` | Passed Node syntax checks on 38 JS files and Prettier on JS, UI CSS and HTML. No separate type or security certification |
| `npm test` | 65 Node tests passed, 0 failed, 0 skipped. 30 core, 15 XCOM, 16 reliability and 4 investigation integration tests. The same command also runs the 20 Stage 1A scenario groups. Generated data, reconstructed declarations and simulated trial observations. |
| `npm run accuracy` | Regenerates [the per-game and per-category benchmark](Accuracy.md). 125 prelabelled synthetic cases. 121 of 122 scored cases matched expected issues, one extra warning, three unsupported. Includes 12 held-out scenarios. Review report differences even if the runner exits successfully |
| `npm run test:public` | Five checks passed, zero failed. Opt-in downloads require curl and network access. [Sources, hybrid fixtures and offline replay](Public-validation.md) |
| `npm run test:ui` | One end-to-end journey passed, zero failed. Requires X or Xvfb. Use `xvfb-run -a -s "-screen 0 2048x1280x24" npm run test:ui` on Linux with Xvfb and xauth. Uses an isolated home and a test-only Electron sandbox switch |
| `npm run bench:ck3` | Script-heavy CK3-style scan: duration per phase and how close the time-left estimate was at 25, 50 and 75%. `MODSCOPE_ROOT=<checkout>` runs another version for comparison; `MODSCOPE_SCAN_THREADS=0` forces one thread. See [Performance](Performance.md) |
| `npm run performance -- results.json` | Six generated sizes. Records scanner duration, RSS, CPU, timer drift and cache hits. Use a fresh filename |
| `npm run build` | Cross-package using the tools and environment variables in [README](../README.md). Check ZIP integrity with `unzip -tq` and compare distributed hashes before installation |

`npm test` also runs `tests/livefixes.test.js` and the Collector tests (`collector/test.js`). The **Test** workflow (`.github/workflows/test.yml`) runs on every pull request and push to main: `npm run check`, `npm test`, `npm run accuracy`, `xvfb-run -a npm run test:ui` and `tests/ui-errors.js`. Set `CHROMIUM_PATH` to point `tests/ui-errors.js` at a Chromium binary that is already installed.

The UI test drives the real renderer, preload bridge, IPC and workers through Playwright. Native file dialog selections are redirected. It exercises empty discovery, manual paths, a missing folder, a 150-mod synthetic CK3 list, missing and broken inputs, rejected and accepted checklist imports, progress, order preview, evidence, graph, diff, filtering, log grouping, symptoms, snapshots, JSON report privacy, process restart and cancellation. The original activation file is checked byte-for-byte. Screenshots are captured at 1366×768 and 1920×1080. Use MODSCOPE_SHOTS to retain them and TEST_APP to point at a staged resources/app directory. No game, mod scripts or mod binaries are executed.

## Stage 1A

All 20 [scenario groups](Stage-bench.md) passed. Run npm run stage to regenerate the report. These cases are synthetic. The four additional filesystem integration tests exercise actual CK3 scanning, two intentional patch asset overrides plus a shared script, disabled or misplaced patches, a version mismatch, a shared requirement, 5,500 repeated log messages, re-evaluation after a provider returns, verification against changed files and build IDs, pause and rewind.

The guided extension of the Electron journey completed 1/1 on Linux. It used an ordered three-entry subset of the larger generated collection. It rejected an incorrect launcher order, recovered after closing the process, corrected an erroneous baseline answer, checked both automatic and manual verification, compared trials, observed two passing controls and a failing pair on a retained prerequisite, exported the history and confirmed invalidation after a file change. The synthetic driver set fixture activation files and supplied simulated outcomes. It restored the fixture bytes. The app did not launch a game. This is one guided workflow, not 20 separate desktop journeys. Public examples were replayed from the prior local cache. No native Windows or real gameplay acceptance was performed.

## Historical side-by-side measurements

One sequential run per revision on the same Linux host. The new harness ran against a saved 0.1 tree with MODSCOPE_ROOT, then against 0.2. Each size uses a fresh child process, generated JSON and INI files, shared overlaps and synthetic binary assets up to 64 KiB. The first scan starts with an empty SQLite index and the repeat uses the same index. Fixture creation is outside scan timing. Disk caches were not flushed. These are observations, with no statistical confidence bounds.

| Mods | Files | First ms 0.1 → 0.2 | Repeat ms 0.1 → 0.2 | Peak MiB 0.1 → 0.2 | 0.2 CPU % first / repeat | 0.2 repeat hits | Host drift ms 0.2 |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 151 | 38 → 38 | 6 → 8 | 44 → 45 | 109 / 116 | 151 | 0 |
| 50 | 779 | 161 → 63 | 52 → 20 | 50 → 50 | 120 / 126 | 779 | 1 |
| 100 | 1562 | 213 → 146 | 57 → 48 | 56 → 54 | 114 / 141 | 1562 | 4 |
| 250 | 3919 | 286 → 186 | 91 → 116 | 71 → 74 | 123 / 170 | 3919 | 5 |
| 500 | 7842 | 496 → 378 | 187 → 165 | 95 → 96 | 127 / 143 | 7842 | 7 |
| 1000 | 15700 | 1168 → 686 | 419 → 432 | 119 → 149 | 116 / 121 | 15700 | 7 |

Run `npm run performance -- results.json` to record raw CPU and drift figures. CPU sums process user and system time across threads so it can exceed 100%. RSS is the child high-water mark, including generation. Drift measures a parent-process 10 ms timer during a child job. Renderer frame rate was not measured. Cached hashes still require traversal and metadata checks. Small text files may be reread. At 1,000 mods the initial scan was 482 ms faster, the repeat 13 ms slower and peak RSS 30 MiB higher.

## Boundaries and outstanding acceptance

No installed Steam games, native Windows session, physical Workshop content or live playsets were available. Test logs came from authored examples or linked public reports. Permission and lock errors include injected failures. No real save was used. Before distributing to other players, test install, upgrade, start, scan, export, uninstall and DPI scaling under an ordinary Windows account. Compare automatic activation against a known launcher list and check a copied log against actual file owners. Keep original saves and playsets untouched. See [limitations](Limitations.md).
