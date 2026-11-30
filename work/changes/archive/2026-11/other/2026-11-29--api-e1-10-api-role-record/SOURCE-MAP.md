# API-E1-10 | inspected source and ownership

Main `579aa750333be3df2b7ca23b5c1328962d74a27a`. Current accepted candidate `52fafa61558bc6b85077da0c174498f07ce59ace`. Paths relative to repository root; new artifacts are explicitly identified in TASKS. DER-dependent anchors refer to current pre-correction source and frozen corrected postconditions, not claims of implemented predecessor code.

tools/dev-environments/src/domain/dev-agent-worker.mjs::validateAgentWorkerReceiptBinding,validateAgentWorkerRecord,assertAgentWorkerTransition,agentWorkerHoldsUnresolvedCustody; dev-worktree-registry.mjs::validateRegistryV1,validateRegistryV2,assertUnattachedReservation,assertAgentWorkerField,compareAndWriteAgentWorker,readAgentWorkerRecord,acquireSlotOperationLock,withRegistryLock; dev-environment-session.mjs::parseDevCliArgs,buildAgentWorkerSelection,resolveDevEnvironmentSelection,readEnvironmentSession,writeEnvironmentSession,assertSessionAgentWorkerMatchesRecord. DER01 supplies corrected v2 session process authority; do not recreate it.

H01: registry `writeRegistry` (329–337), `mutateRegistry` and `compareAndWriteAgentWorker` share publication; current writeFileSync/rename lacks fsync. 10 owns v2 durable publication and required journal checkpoint, including transition predicates. [Shared exact contract](../JOURNAL-CUSTODY.md). 15 owns file format/append and 13 paired initialization; 16 threads returned record.

**Write collision:** DER01–03 session/registry/exec; 13–14 same owners sequential; no other registry rewrite.

**Preservation:** existing legacy API/Next routes, Worker-only profile and default/release graphs, no real provider/game effects. No broad search or redesign delegated; confirm named anchors and predecessor signatures only. Material discrepancy stops affected task.

**DER01 corrected ABI:** `observeV2SessionOwnership({owner,session,processDeps,checkout})` returns state/reason/tilt/forward/incarnation/processesStopped. `pendingSpawn` in existing private v2 session is an unknown/refusal, even if base flags say parked/active; only owning spawn transaction may settle/clear it. Preserve full exact incarnation (scope, PID, ticks, startedAt), original child identity, owner/slot lock and latest same-incarnation publication. Do not introduce independent lease, overwrite pending, or signal/scale on unknown. DER02 adds exact admitted Docker and Pod/container/restart/node tuple; use actual joined result, not an inferred ABI. See current DER01/02 packets.
