# API-E1-17 | inspected source and ownership

Main `579aa750333be3df2b7ca23b5c1328962d74a27a`. Current accepted candidate `52fafa61558bc6b85077da0c174498f07ce59ace`. Paths relative to repository root; new artifacts are explicitly identified in TASKS. DER-dependent anchors refer to current pre-correction source and frozen corrected postconditions, not claims of implemented predecessor code.

01–16 source receipts; current governing DER tests, Next legacy branch if joined; existing `pnpm repo:module-graph`, apps/api tests, Worker tests, Temporal runtime tests, `infra/images/development/tests`, workload chart tests, `tools/dev-environments/test` fixtures. Actual no cluster in this tier. Owner acceptance lead compares exact SHA and baseline failures.

Consumer gate only: [JOURNAL-CUSTODY](../../../../../designs/archive/api-foundation/implementation-record/JOURNAL-CUSTODY.md) exact checkpoint, [CAPACITY](../../../../../designs/archive/api-foundation/implementation-record/CAPACITY.md) both reservation entry paths; 16 proof-only mismatch. 17 joins already-owned fixtures, no new architecture or live gate.

**Write collision:** None beyond normal shared Git/catalog join.

**Preservation:** existing legacy API/Next routes, Worker-only profile and default/release graphs, no real provider/game effects. No broad search or redesign delegated; confirm named anchors and predecessor signatures only. Material discrepancy stops affected task.

**DER01 corrected ABI:** `observeV2SessionOwnership({owner,session,processDeps,checkout})` returns state/reason/tilt/forward/incarnation/processesStopped. `pendingSpawn` in existing private v2 session is an unknown/refusal, even if base flags say parked/active; only owning spawn transaction may settle/clear it. Preserve full exact incarnation (scope, PID, ticks, startedAt), original child identity, owner/slot lock and latest same-incarnation publication. Do not introduce independent lease, overwrite pending, or signal/scale on unknown. DER02 adds exact admitted Docker and Pod/container/restart/node tuple; use actual joined result, not an inferred ABI. See current DER01/02 packets.
