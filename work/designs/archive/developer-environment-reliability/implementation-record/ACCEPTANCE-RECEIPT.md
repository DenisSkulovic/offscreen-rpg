# Developer Environment Reliability E1 | bounded owner-acceptance receipt

**Date:** 2026-11-30. **Actor:** repository owner, through the integration commission. **Accepted source:** `6944cc4500f3f867f4286f5d35b0cc4b1f3d5422` on `implementation/developer-environment-reliability`.

**Decision.** The owner accepts the implemented source foundation and the demonstrated operational improvements and defers complete native qualification. The original complete native gate is superseded by this staged integration decision. It is **not** passed and no native behavior beyond the table below is certified. Native certification is deferred, not waived.

| Scope | Disposition |
| --- | --- |
| DER-E1-01–04 and corrective receipts H01–H03, native image equivalence, retained memory profile | Source construction and accepted corrections: [01](../../../../changes/archive/2026-11/infrastructure/2026-11-29--der-e1-01-session-custody/CHANGE.md), [02](../../../../changes/archive/2026-11/infrastructure/2026-11-29--der-e1-02-artifact-identity/CHANGE.md), [03](../../../../changes/archive/2026-11/infrastructure/2026-11-29--der-e1-03-native-evidence/CHANGE.md), [04](../../../../changes/archive/2026-11/infrastructure/2026-11-29--der-e1-04-image-factory/CHANGE.md), [H01–H03](H-SOURCE-ACCEPTANCE-RECEIPT.md), [image equivalence](H-NATIVE-IMAGE-EQUIVALENCE-RECEIPT.md), [retained profile](H-RETAINED-PROFILE-RECEIPT.md). Offline proof as recorded in each receipt |
| Demonstrated natively on `dev-3` | Warm reuse of both artifacts with no rebuild; ordinary startup (86.4 s and 71.8 s `phase=ready`, seven roles Ready); supported park; fallback re-admission of a retained parked Agent Worker (retained-profile correction worked); Pod resources 384/768 Mi verified |
| Lean campaign `3221bc27` | 5 PASS, 1 FAIL (`idle` p95 over the 256 MiB request), 11 NOT RUN |
| Fallback workload campaign `e8855556` | 9 case-level PASS, 8 NOT RUN. Stage evidence **failed**: the watcher ended prematurely (`watcher-invalid`), cause not established |
| Later attempts `de09f792`, `1b720c42` | Pre-admission or operator orchestration refusals; no workload case executed |
| Full native 17-case oracle | **NOT PASSED.** No finalize receipt exists |
| Design | Archived. Not a runtime certification |

**Retained, not waived.** Every original [WR-E1-06 proof criterion](../../../../changes/archive/2026-11/worker-runtime/2026-11-29--wr-e1-06-joint-qualification/PROOF.md) stays required: the 17-case oracle, the 20-minute specimen window, lean RAM and capacity, replay and replacement, two replicas, shutdown and privacy, cleanup, and a stage-level evidence PASS. The deferred campaign is [TASK-WR-NATIVE](../../../../tasks/open/2026-11-29--wr-e1-native-qualification-matrix/TASK.md); a future campaign needs fresh owner authorization, a new run UUID and capacity authority.

**Known nonblocking limitations carried (not fixed here).** Watcher transport lifetime and missing termination diagnostics; misleading foreground exit reporting (`rollback-incomplete ... slot-operation-busy`) during a concurrent stop (Medium, retained for follow-up); cooperative numeric PID check is not atomic process-handle signalling (M01); repeated context hashing and image verification cost (M02); two Low findings of readiness pass 03. DER-E1-05 physical Docker context isolation remains deferred planner-held work and is not opened or commissioned.

**Default profile unchanged.** The default Agent Worker memory profile stays lean (256/512 MiB). The lean campaign failed its idle p95 envelope and the fallback profile (384/768 MiB) passed every case that ran, so subsequent authorized qualification should select `--agent-worker-memory fallback` with `--owner-permits-fallback true`. This is a recommendation, not a default change.

**Evidence.** [Evidence run](../../../../../evidence/runs/2026-11-30-der-e1-native-qualification.md); private journals, watcher records and logs under `.offscreen/qualification/` in the attached `dev-3` checkout, copied to `~/offscreen-evidence/der-e1-2026-11-30/`. Final custody: `dev-3` parked, 7 Deployments 0/0, 0 Pods, ownership record retained. No paid provider calls.

**Not claimed.** Replay, replacement, two-replica or one-after-two proof, second cold specimen, shutdown, privacy, cleanup, a complete oracle verdict, release or production readiness.
