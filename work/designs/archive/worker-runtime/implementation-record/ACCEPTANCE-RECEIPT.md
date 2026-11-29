# Worker Runtime E1 | bounded owner-acceptance receipt

**Date:** 2026-11-29. **Actor:** repository owner, through the integration commission. **Accepted source:** `f81341694dc7412d42facf3df28073eb7bb3eafc` on `implementation/worker-runtime`.

**Decision.** The owner revised the final acceptance boundary to **initial source foundation acceptance**. The original complete native gate is superseded by this staged integration decision. It is **not** passed and no native behavior is certified.

| Scope | Disposition |
| --- | --- |
| WR-E1-01–05 | Existing completed source receipts retained |
| WR-E1-06 | Maintained qualification tooling and recorded offline evidence accepted at bounded source scope. Native matrix deferred |
| Design | Archived. Not a runtime certification |

**Retained, not waived.** Every original [WR-E1-06 proof criterion](../../../../changes/archive/2026-11/worker-runtime/2026-11-29--wr-e1-06-joint-qualification/PROOF.md) stays required for the later operational qualification: the 17-case oracle, the 20-minute window, lean RAM and capacity, replay and replacement, two replicas, shutdown and privacy, and cleanup. The deferred campaign is [TASK-WR-NATIVE](../../../../tasks/open/2026-11-29--wr-e1-native-qualification-matrix/TASK.md), gated on the successor source corrections for the four defects in the [evidence](../../../../../evidence/runs/2026-11-29-worker-runtime-e1.md).

**Evidence.** [Evidence run](../../../../../evidence/runs/2026-11-29-worker-runtime-e1.md). Offline 618/620 (two baseline-matching lifecycle failures), module graph and four application closures unchanged; live: dev-2 provisioning, Agent Worker activation and the platform stdin correction. Campaign `35a98483-a355-4edd-a1fb-7a404e1a3aea`: admission PASS, lean-cold-1 PASS, normal FAIL (`agent-exec-lease`), remainder NOT RUN. No paid provider calls.

**Not claimed.** Native dispatch, replay, resource envelope, two-replica, shutdown or privacy qualification; production, release, or a ready default deployment.
