# TMP-01 | task queue

Base: see CHANGE. State: Proposed; selected task: none. Serial T01 → T02 (test build consumes T01); no parallel writes/build. Coordinator owns staging/join. Contract: specimen and SDK-LIFECYCLE §§2–3 linked in CHANGE.

## T01 | Native one-shot public entry | PLANNER-READY (candidate only)

DEPTH=PATCH

Requires: commissioned Change, accepted specimen and installed exact SDK 1.24.0. May write `packages/foundation/temporal-runtime/src/worker.ts`, `package.json`, `README.md` in that package only. Read specimen, `src/client.ts`, `package.json`, `tsconfig.json`. Copy specimen, format touched file; add `./worker` export exactly `{"types":"./dist/worker.d.ts","default":"./dist/worker.js"}`; preserve all other exports. Public surface only `startTemporalWorker`, types `TemporalWorkerOptions`, `RunningTemporalWorker`. Keep error/custody algorithm; validation before I/O, startup abort before/during connection, late create run then shared close, native state, run settlement, no unhandled derived rejection, failure and conservative retention. Remove stale README link to demolished technical execution document; describe transitional root and new entrypoint, no runtime claim. Do not alter legacy APIs, add dependencies or pass through unverified plugin options. Test: `pnpm --filter @offscreen/temporal-runtime typecheck`. Negative: installed types or synchronous plain run contract materially incompatible → stop, no redesign. Receipt: exact files and compile outcome.

## T02 | Focused lifecycle regression | PLANNER-READY (candidate only)

DEPTH=PATCH

Requires T01 source and compile. May write `packages/foundation/temporal-runtime/test/unit/worker.test.mjs` only. Read new `src/worker.ts`, existing `test/unit/client.test.mjs` harness, `test/unit/host.test.mjs` deferred pattern, PROOF. Use Node `node:test` and assert; substitute SDK static factories sequentially, restore even on failure. Use controllable promises, real options assertions and ordered call trace, no timer sleeps or public mock API. Cover PROOF matrix. Test from root `pnpm --filter @offscreen/temporal-runtime test`; do not run native suites. Negative: run rejection or shutdown failure never calls native close; invalid config never connects. Stop on inability to mock safely or on contradiction of actual installed SDK. Receipt: case names/count, test output and observed negative, no native claim.
