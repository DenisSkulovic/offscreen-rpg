# LIB-E1-12 | PARKED 2026-12-01 (IMPLEMENTED PARTIAL — NOT JOINED)

Branch `change/lib-e1-12-native-harness`, worktree `/home/dskul/projects/offscreen-rpg-lib-e1-12`, baseline `5c2c0ec16`. Packet stays open; do not archive.

| Card | State | Commit |
| --- | --- | --- |
| T01 target/identity guards, native runner refusals, barrier | DONE offline (546) | `e5f986414` |
| T01R reference successor + exact retained replay | DONE offline, recording-stub proof only | `aa3ef4d9c`, `b6c060e5c` |
| T02 history/opening/reference + mutation case registries | Case definitions DONE, executors source-only | `754b4d942`, `c58aa657f` |
| T03 adoption/capacity/plan registries | Case definitions DONE, executors source-only | `f8469e2f3`, `838595cc9` |
| T04 journey, runner, NATIVE.md | PARTIAL | `4f100f78b`, `c836732ac`, `a2a3a0442` |

**Not implemented (every native case ends HOLD, never PASS):**
1. Seed ports `seedHistory`, `seedMixedSuccessor`, `substituteAuthorization`, `seedMutationStage`, `seedAdoptionStage`, `seedCapacityStage` (`seed-unimplemented`). `seedReference`/`seedOpening` are implemented. Needs: an admitted campaign chain (admitFixtureOpening → issueFixtureInvocation → recordFixtureConsultation → body/result → prepareAdoption → publishFixtureCaller → newer head) read back from SQL.
2. The nine journey step executors (`no-executor`).
3. Origin counting: no counting origin handler exists (`origin-probe-unimplemented`).

**Planner decisions needed:** (a) `substituteAuthorization` return shape (second valid issuer permission vs prepared ref); (b) CONSTRUCTION §5.1 per-scope handler event counts vs same port after restart — a counting proxy cannot occupy manifest `localPort` without moving the kubectl forward; (c) row-cap scope for A7 (legal 2048-slot tier adds 2048 to the 1,048,576 defensive tier if the cap is a total); (d) row counts for the 256/2000/4096 tiers; (e) authorization-class plans and A5 scope/base/scene/candidate-change races are not covered; (f) `service.history` exposes only `readPassage()`, so `expectedOldPinnedPaths` is not asserted (passage and view are).

**Unverified expectations (native will confirm or correct):** refusal codes `not-eligible`/`conflict` in race cases, losing-key delta of 1, `permit_state` shape, catalog column order, recover/abandon barrier ordinals, `fixture_admit`/`library.mutation` route names, real kubectl/docker JSON shapes.

**Proof boundary:** offline recording-stub proof only. No PostgreSQL, Kubernetes, object storage, provider call or cleanup was run.

**Planner disposition:** [Corrective resume packet](RESUME.md) resolves the parked questions, corrects the native proof oracles and bounds the next source-only dispatch. Historical receipt above remains unchanged; no native authorization or join.
