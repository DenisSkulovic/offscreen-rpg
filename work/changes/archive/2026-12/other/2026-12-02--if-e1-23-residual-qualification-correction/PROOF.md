# IF-E1-23 | Assigned proof

Assigned proof matrix (planned); actual offline results are in the closure section below.

Offline only. Run at Change root with existing built dependencies used by IF22 proof. Rebuild only missing/stale required compiled packages via established repository build route; no dependency changes. No provider/credential/infra access.

| Boundary | Positive | Discriminating negative |
| --- | --- | --- |
| Actual frozen runtime/operator port | Exact original keys and callable methods; inspect enters inert transaction sentinel; original frozen | No Proxy TypeError; deadline rejection before transaction; synchronous permit refusal remains synchronous |
| Value custody | Sync result and exact async promise/result survive a deadline crossing after admission | No post-call check, no extra invocation |
| Real composed native setup | Endpoint rejection while cleanup authorized drains registered worker/host | Deferred rejection after G starts zero shutdown/close/rm, unresolved owner receipt and immutable sealed journal |
| Actual native cancellation | Expired ordinary phase inside grace allows bounded finally stop; already-started stop may finish | Resume actual continuation at/after G or after owns false; no new stop/close, no false PASS; refused cleanup cannot flow into ordinary effects |
| Existing suite | All existing accepted timing/custody and manifest discriminators preserved | No removed/relaxed tests to obtain PASS |

Worker focused checks: `node --test --test-timeout=60000 --test-name-pattern='IF-E1-23 T01' tools/verification/suites/packages/inference/qualify.test.mjs` (T02 analog). Parent final: `node --test --test-timeout=60000 tools/verification/suites/packages/inference/qualify.test.mjs`; `node --check` all three changed MJS; `git diff --check`. Compare with 161/161 baseline; report actual results, no new failures/skips. Parent source gate: only assigned executable files changed; archive and normal join/publish to target after gate, then independent source acceptance of residual P02-H01/H02 only. Do not run real SQL/native: 0/25 and 0/5 remain NOT RUN. No paid calls. Record actual SHAs, tests, custody (none acquired) and remaining joint proof. No final Design acceptance or main integration.

## Final closure (offline source proof only, 2026-12-02)
Worktree `offscreen-rpg-if-e1-23`, base `c360de9c4` (IF22 joined `47770eddc`; readiness `fc5dc74fe`). Source commits: T01 `f89cddf39`, T02 `bc5e09554` (source HEAD `bc5e09554`). Parent-run, direct execution (no worker: both tasks small and context-dependent). Observed model: Sonnet 5.5. Dependencies installed offline from the pnpm store (`--frozen-lockfile --offline`); compiled packages were turbo cache hits; no lockfile or dependency change.

| Command | Exit | Result |
|---|---|---|
| `node --test --test-timeout=60000 --test-name-pattern='IF-E1-23 T01' .../qualify.test.mjs` | 0 | 2/2; the same tests FAIL on the previous Proxy guard (`'get' on proxy ... read-only and non-configurable data property` TypeError) |
| `node --test --test-timeout=60000 --test-name-pattern='IF-E1-23 T02' .../qualify.test.mjs` | 0 | 7/7; all 7 FAIL against the previous `native-cases.mjs` |
| `node --test --test-timeout=60000 .../inference/qualify.test.mjs` | 0 | 170/170, 0 fail, 0 cancelled, 0 skipped (baseline 161 + 2 + 7); no test removed or relaxed |
| `node --check` fixture-db, native-cases, qualify.test; `git diff --check` | 0 | |
| `git diff --name-only c360de9c4` (source) | | only `fixture-db.mjs`, `native-cases.mjs`, `qualify.test.mjs`; no production source, schema, grant, dependency or shared infrastructure |

Dispositions. **P02-H01:** `guardFixturePort` now returns a fresh facade (own descriptors copied onto a new object with the original prototype; function-valued data descriptors replaced by a closure that checks before invocation, rejects for AsyncFunction and throws synchronously otherwise, then returns `Reflect.apply(original, port, args)` unchanged; frozen original gives frozen facade). Proven on a frozen fake and on the ACTUAL compiled `createUsageCustody`/`createUsageCustodyOperator` objects over an inert transaction sentinel: same own keys, all methods callable, live `inspectOperation` reaches the sentinel, expired never does, `consumePermit` refusal stays synchronous, sync results and promise identity survive a crossing. **P02-H02:** the direct `host.close()` catch around endpoint verification is removed (the refusal reaches the composed acquisition owner, which already registered host and worker); `native.stopWorker({cleanup})` checks immediately before the host call (ordinary: phase checkpoint; cleanup: fresh control derived from the attached phase, same owns/G, 60s cap, no await between check and call); the cancellation `finally` uses cleanup mode, no longer swallows failure, is followed by a checkpoint before ordinary effects, and the redundant second stop for known cancellation is removed; ordinary stops are followed by a checkpoint.
Proof limits / NOT RUN: all 25 SQL segments and 5 native groups against real Docker/PostgreSQL/Temporal (0/25, 0/5); native proof uses functional fakes for the Temporal host/client around the real `createNativeFixture`, composed acquisition, runner and native-cancel case code; no provider, funded or live-SQL operation; no custody or resource acquired. M01 (current-control native custody limitation) and L01 left untouched. Independent residual source acceptance of P02-H01/H02 at the joined SHA is pending; joint qualification and final Design acceptance remain held.
