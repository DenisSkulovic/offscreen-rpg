# DER-E1 native qualification campaigns | 2026-11-30 | bounded owner acceptance, full oracle NOT PASSED

**Native certification is deferred, not waived.** All runs were provider-free on the owned slot `dev-3` (`kind-offscreen-dev` / `offscreen-dev-3`, `--authorize-live worker-runtime-e1`). No source was modified during any campaign. Private journals, watcher records and Pod logs stay private under `.offscreen/qualification/<UUID>/` in the attached `dev-3` checkout and are not committed. This file is the sanitized reconstruction from those records and the operator logs.

**Artifact (constant):** agent image fingerprint `6bb23c1aaf8849e5769597468eba6e25b7f3ea4b4e205f2fd1f99bae691c7acc`; admitted loader/target `sha256:8ac8795757d6d4f322af19ae0dcd88f27490e367ba8c183e8ebf91aa311cedd5`, manifest `sha256:b8f991658936519949a747e1c53fc0016b5867c960f5beec52c4402cd8a96d05`, config `sha256:f335dc257915110752dbb6c7493a3786ff909a698c595f2a4aba18f882294d5c`, container bundle `5a68fe93eeb765ea49f3ed6a0b0d3b597b84a81d710122b3582b0f7feb803b06`. Accepted source `6944cc4500f3f867f4286f5d35b0cc4b1f3d5422` on `implementation/developer-environment-reliability`.

## Campaign register

| Campaign UUID (prefix) | Source | Result |
| --- | --- | --- |
| `a6907868` | `77c6ecb1` | `initial` PASS; activation blocked `image-identity,image-proof-missing` (containerd import wrapper digest). Corrected by the native image equivalence receipt. No workload case ran |
| `9a274964` | `50c4af8f` | `initial` PASS; warm activation `phase=ready` in 86.4 s, both artifacts reused, no rebuilds; owner stopped before `lean`. All 17 NOT RUN |
| `3221bc27` | `c185718d` | **Lean profile, halted at `idle`:** 5 PASS, 1 FAIL, 11 NOT RUN (below) |
| `1796a05e` | `c185718d` | Fallback requested; activation refused `agent-worker-profile: changing the memory profile of a retained agent-worker is not supported`. Only `initial`; 17 NOT RUN. Corrected by the retained-profile receipt |
| `e8855556` | `6944cc45` | **Fallback profile, `lean` stage:** 9 case PASS, 8 NOT RUN; stage evidence gate failed, watcher ended (below) |
| `de09f792` | `6944cc45` | Pre-admission refusal `artifact-unadmitted` at `lean` (below). 17 NOT RUN |
| `1b720c42` | `6944cc45` | Operator readiness fence not satisfied; `lean` never invoked (below). 17 NOT RUN |

## Lean-profile campaign `3221bc27` (request 256 MiB, limit 512 MiB)

Host build 3/3 cached; startup 71.8 s (`phase=ready`, all seven workloads Ready, both artifacts reused). `lean` 12:18:22Z-12:21:25Z, halted `idle`.

| # | Case | Verdict |
| --- | --- | --- |
| 1-4 | admission, normal, duplicate, malformed | PASS |
| 5 | lean-cold-1 | PASS (peak 352,092,160 B) |
| 6 | lean-cold-2 | NOT RUN |
| 7 | idle | **FAIL** `p95-over-request`: p95 296,112,128 B (282.4 MiB) over the 268,435,456 B request; peak 359,047,168 B under the 512 MiB limit; CPU throttle counter 30 to 110; no OOM, restart or forced kill |
| 8-17 | sequential-30 through cleanup | NOT RUN (halted after idle) |

Stop: no retry or fallback without authorization; parked with `pnpm dev:stop`; watcher stopped.

## Fallback-profile campaign `e8855556` (request 384 MiB, limit 768 MiB)

Retained Deployment UID unchanged; live Deployment and Pod resources 384 Mi / 768 Mi verified. Lean `13:35:22Z-13:48:00Z` (12 m 38 s of the 20 min window).

| # | Case | Verdict |
| --- | --- | --- |
| 1-4 | admission, normal, duplicate, malformed | PASS |
| 5 | lean-cold-1 | PASS (peak 253,566,976 B) |
| 6 | lean-cold-2 | NOT RUN |
| 7 | idle | PASS (peak 316,424,192 B; p95 253,751,296 B, under the 384 MiB request) |
| 8 | sequential-30 | PASS (peak 346,673,152 B) |
| 9 | burst-5 | PASS |
| 10 | post-idle | PASS (peak 359,907,328 B; p95 288,694,272 B) |
| 11-17 | replay, replacement, two-replicas, one-after-two, shutdown, privacy, cleanup | NOT RUN |

All peaks are under the 805,306,368 B limit. **Stage evidence failed:** `final-high-water-unavailable` and `final-observation-unavailable:watcher-invalid`. The watcher stopped itself at 13:44:55Z (`state:"invalid"`, 21 records, 2 followers) about 9.5 min into `lean`. The retained output records only the stop line; the cause is not established. The campaign was also affected by an operator error (a foreground launcher killed under `timeout`, then an unplanned park and re-admission before `lean`, so the watcher saw two Pod generations); that is a candidate contributor, not a finding. No receipt was written. The measurement is encouraging but is not qualification.

## Subsequent attempts (no workload case executed)

- **`de09f792`, 2026-11-30 14:20-14:22Z:** `initial` PASS, watcher initialized, activation observed Ready by Deployment readiness 54 s later; `lean` refused `artifact-unadmitted` (`No active admitted record`) because the launcher had not yet completed activation. Operator orchestration error: Kubernetes Deployment readiness was used as authorization. The `lean` stage never began (journal holds only `initial`). A concurrent park attempt was correctly refused `slot-operation-busy`; the later supported `pnpm dev:stop` exited 0.
- **`1b720c42`, 2026-11-30 14:35-14:39Z:** orchestration changed to require the launcher `phase=ready` line, durable record `active`, released operation lock, `dev:status`, and the watcher row and follower. The launcher printed `phase=ready` and the watcher saw the Pod ready, but the wrapper's combined fence did not pass within its 200 s cap, so `lean` was never invoked. The failing fence condition was not identified (candidate: the wrapper's own `dev:status` or lock probe; unverified). Parked after the startup lock released: `pnpm dev:stop` exit 0.

Both are pre-admission operator refusals, not workload failures.

## Final custody and what is not claimed

`dev-3`: `phase=parked`, 7 Deployments 0/0, 0 Pods, no Tilt, watcher or monitor process of any campaign; retained ownership record and private evidence preserved. Demonstrated: warm reuse of both artifacts with no rebuild, ordinary startup, supported park, and fallback re-admission of a retained parked Worker. **Not claimed:** the full 17-case oracle, replay, replacement, two-replica and one-after-two transitions, second cold specimen, shutdown, privacy, cleanup, a stage-level evidence PASS, or a finalize receipt. Remaining issues are owned by the deferred [TASK-WR-NATIVE](../../work/tasks/open/2026-11-29--wr-e1-native-qualification-matrix/TASK.md); acceptance boundary in the [DER acceptance receipt](../../work/designs/archive/developer-environment-reliability/implementation-record/ACCEPTANCE-RECEIPT.md).
