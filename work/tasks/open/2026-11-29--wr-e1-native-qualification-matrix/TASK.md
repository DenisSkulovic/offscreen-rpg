# TASK-WR-NATIVE | Worker Runtime E1 native qualification matrix (deferred)

**State:** Proposed / unselected; **not started**. The original source prerequisites were corrected by the accepted DER-E1 source (below); the remaining blockers are operational and require a fresh owner authorization before any campaign.
**Kind:** operational (owner-operated native campaign)
**Requested by / selected by:** owner deferred this on 2026-11-29 when it accepted the bounded WR-E1 source foundation; not selected, not commissioned.
**Linked Design/Change:** archived [Developer Environment Reliability E1](../../../designs/archive/developer-environment-reliability/README.md) ([acceptance receipt](../../../designs/archive/developer-environment-reliability/implementation-record/ACCEPTANCE-RECEIPT.md), [native evidence](../../../../evidence/runs/2026-11-30-der-e1-native-qualification.md)); archived [Worker Runtime E1](../../../designs/archive/worker-runtime/README.md); original gate [WR-E1-06 PROOF](../../../changes/archive/2026-11/worker-runtime/2026-11-29--wr-e1-06-joint-qualification/PROOF.md) (all original proof criteria stay in force; this Task does not restate or weaken them); [acceptance receipt](../../../designs/archive/worker-runtime/implementation-record/ACCEPTANCE-RECEIPT.md); [evidence](../../../../evidence/runs/2026-11-29-worker-runtime-e1.md).
**Source SHA / fixture:** accepted DER-E1 source `6944cc4500f3f867f4286f5d35b0cc4b1f3d5422` on main after the owner-authorized integration (a later main commit that contains it may be used; bind the exact clean committed candidate at commission). Reuse the parked `dev-3` slot and admitted artifact only after fresh verification; do not treat these notes as admission authority.
**Evidence destination:** `evidence/runs/<date>-worker-runtime-e1-native-matrix.md` (actual path on execution).

## Outcome and boundary

Run the complete original WR-E1-06 native matrix once on one owner-approved `dev-N` slot with the maintained driver (`apps/agent-worker/test/qualification.mjs`, native adapters, `qualification-watch.mjs`): the 17 fixed cases `admission, normal, duplicate, malformed, lean-cold-1, lean-cold-2, idle, sequential-30, burst-5, post-idle, replay, replacement, two-replicas, one-after-two, shutdown, privacy, cleanup`, the 20-minute specimen window, one allowed 768 MiB fallback repeat, isolated Docker replay by verified image ID, and shutdown/privacy evidence. Completion is the driver's complete-oracle verdict and the register of any FAIL or NOT RUN. No product change, provider call or spend.

## Source prerequisites: satisfied; remaining qualification issues

The four original source defects (registry lease, process observation, bundle identity, image build cost) are corrected or measured by the accepted DER-E1 source. [DER acceptance receipt](../../../designs/archive/developer-environment-reliability/implementation-record/ACCEPTANCE-RECEIPT.md) records what native runs demonstrated and what did not pass: lean campaign 5 PASS / 1 FAIL (`idle` p95) / 11 NOT RUN; fallback campaign 9 case PASS / 8 NOT RUN with stage evidence failed; later attempts were operator refusals. **Outstanding, this Task owns them (it must not edit source; a source defect returns to the acceptance lead as a new Change):**

1. **Watcher transport lifetime and continuity.** The read-only watcher ended itself (`state:"invalid"`) mid-stage in campaign `e8855556`, voiding the stage evidence gate (`final-high-water-unavailable`, `final-observation-unavailable`), with no termination diagnostic. Cause is unestablished (watch-stream end, log-follower exit, Pod identity change or the operator's earlier relaunch). Needs diagnostics and a source Change before a campaign can be trusted; the watcher lifetime cap is 1,500 s.
2. **Reliable operational orchestration.** Readiness must be authoritative: the launcher's completed `phase=ready`, durable agent-worker record `active`, released startup operation lock, `dev:status` ready for the selected slot and all seven roles, and the exact watcher row and follower. Kubernetes Deployment readiness alone must never authorize a driver stage (campaign `de09f792` was refused `artifact-unadmitted` for this reason). The launcher runs as a persistent owned background process, never under `timeout`; no park while the startup lock is held. A wrapper that gated on a combined fence also failed to pass in campaign `1b720c42`; its failing condition is unidentified.
3. **Realistic overall duration.** The 20-minute window opens at `lean` begin; `lean` alone took 12 m 38 s, leaving little for replay, replacement, two-replica, one-after-two, three park/re-admit cycles and finalize. The original window is unchanged; the owner decides any bounded extension (`--owner-extends-window-minutes`) before the campaign, not mid-run.
4. **Outstanding proof.** replay, replacement, two-replicas, one-after-two, second cold specimen (`lean-cold-2`), shutdown, privacy and cleanup have never run natively, and no finalize oracle receipt exists. The full original oracle is preserved unchanged.
5. **Profile.** Recommend `--agent-worker-memory fallback` with `--owner-permits-fallback true` for the authorized qualification (the lean profile failed `idle` p95 over the 256 MiB request; fallback passed every case that ran). Do not change the default profile silently.
6. **Carried limitations.** Misleading foreground launcher exit (`rollback-incomplete ... slot-operation-busy`) during a concurrent stop (Medium); DER-E1-05 physical Docker context isolation remains deferred planner-held work.

**A future campaign requires fresh explicit owner authorization** naming slot, exact clean candidate, capacity (two replicas) and live token, with a new run UUID; prior journals stay immutable. No automatic retry. This Task is not selected and is not started.

## Environment / preconditions / permission

- Explicit owner live authorization naming the slot, the candidate SHA and `--authorize-live worker-runtime-e1`; Kind context `kind-offscreen-dev`, namespace `offscreen-dev-N`; capacity admission for the two-replica case; host headroom for the isolated replay container.
- No provider calls, foreign environments, release resources, tenant deletion, Docker image rebuild beyond the ordinary owned activation, or manual `kubectl` mutation.
- Operator sequence is the one recorded in the [implementation record](../../../designs/archive/worker-runtime/implementation-record/README.md) (initial, watcher, owner activation, lean, replay, replacement, two, one, shutdown, finalize).

## Acceptance and diagnostic negative

- Positive: every one of the 17 cases PASS with the driver's journaled evidence. Do not infer PASS from exit status.
- Negative: any case FAIL or NOT RUN, window exhaustion, an ambiguous intent, a missing shutdown or privacy record, or an unattributed resource failure. Record it; do not retry silently or repeat the fallback more than once.
- Stop: source or tenant drift, a changed artifact, an unsettled prior operation, unavailable capacity. Use a new run UUID for a new attempt.
- NOT-RUN criteria: any unmet gate is recorded as NOT RUN, never as a pass.

## Receipt and closure

Commands, start/finish, source SHA and dirty state, slot, run UUID, image ID, bundle hash, per-case verdicts, peak and p95 memory, shutdown timing basis (`application-draining-event`, an application-observed signal-handling boundary, not an independent SIGTERM arrival), evidence paths and follow-ups. Done means executed and reconciled. Only a full PASS lets the owner promote the native claim in the [Agent Worker owner](../../../../docs/technical/platform/agent-worker.md); until then the foundation stays "source-accepted, native NOT qualified".
