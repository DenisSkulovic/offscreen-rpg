# TASK-WR-NATIVE | Worker Runtime E1 native qualification matrix (deferred)

**State:** Proposed / unselected. **Blocked** on the successor source corrections below.
**Kind:** operational (owner-operated native campaign)
**Requested by / selected by:** owner deferred this on 2026-11-29 when it accepted the bounded WR-E1 source foundation; not selected, not commissioned.
**Linked Design/Change:** archived [Worker Runtime E1](../../../designs/archive/worker-runtime/README.md); original gate [WR-E1-06 PROOF](../../../changes/archive/2026-11/worker-runtime/2026-11-29--wr-e1-06-joint-qualification/PROOF.md) (all original proof criteria stay in force; this Task does not restate or weaken them); [acceptance receipt](../../../designs/archive/worker-runtime/implementation-record/ACCEPTANCE-RECEIPT.md); [evidence](../../../../evidence/runs/2026-11-29-worker-runtime-e1.md).
**Source SHA / fixture:** the main commit that carries the successor corrections. NOT-YET-KNOWN. The accepted-source commit `f81341694dc7412d42facf3df28073eb7bb3eafc` is the reference but **cannot** run the matrix (defects 1 and 2).
**Evidence destination:** `evidence/runs/<date>-worker-runtime-e1-native-matrix.md` (actual path on execution).

## Outcome and boundary

Run the complete original WR-E1-06 native matrix once on one owner-approved `dev-N` slot with the maintained driver (`apps/agent-worker/test/qualification.mjs`, native adapters, `qualification-watch.mjs`): the 17 fixed cases `admission, normal, duplicate, malformed, lean-cold-1, lean-cold-2, idle, sequential-30, burst-5, post-idle, replay, replacement, two-replicas, one-after-two, shutdown, privacy, cleanup`, the 20-minute specimen window, one allowed 768 MiB fallback repeat, isolated Docker replay by verified image ID, and shutdown/privacy evidence. Completion is the driver's complete-oracle verdict and the register of any FAIL or NOT RUN. No product change, provider call or spend.

## Prerequisite successor source corrections (a separate Change; this Task must not edit source)

1. **Registry lease.** The v2 launcher records the session PID and start ticks but leaves the legacy registry lease null, and agent execution requires that lease (`agent-exec-lease`). Execution custody must be derived from the v2 session identity.
2. **Process observation.** Qualification must not infer "processes stopped" from an absent registry lease. It must observe the session PID/start ticks.
3. **Bundle identity.** The driver must not require host-built bundle bytes to equal container-built bytes. It compares the dependency pins and complete plugin snapshot, and records the actual container bundle hash as the artifact identity (the 2026-11-29 specimen was reconciled by hand: `5a68fe93eeb765ea49f3ed6a0b0d3b597b84a81d710122b3582b0f7feb803b06`).
4. **Image build cost (investigation, not a gate).** Repeated expensive image builds need a separate fingerprint/cache investigation. The Task may proceed without it, with the build time recorded outside the 20-minute window.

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
