# PX-E1-01 | proof assignments

**Status:** NOT RUN. P3/P4: actual service durable-negative and guarded HTTP reason; full-range successful publication deferred to D07.

- T01: Source gate: inspect ordering and exact shared schema; 01/T02 actual service proof, 01/T03 transport proof.
- T02: Author test only unless disposable execution separately authorized; owner 10 runs `pnpm --filter @offscreen/game-authority build`, then `node --test apps/game-authority/test/wr07b-launch-put.integration.test.mjs` with existing fixture prerequisites. Record actual NOT RUN if no DB.
- T03: Build existing game-authority and api packages, then `node --test apps/api/test/game-authority-seam.test.mjs apps/api/test/game-authority-client.test.mjs` (provider-free loopback fixture).

Focused receipts are source evidence, not owner acceptance. 10 owns joint P1–P6 and actual built/disposable proof; authorization separate. Do not run broad joint suites in each child. Report exact SHA, command, status and any skipped prerequisite. No false PASS.

Actual public HTTP status/marker/owner/reason is JOINT-PROOF A2 (10/T01); direct seam fixture does not establish public response. Source join may precede actual joint execution, no main cutover until P3/P4 pass.
