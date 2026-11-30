# API-E1-13 | inspected source and ownership

Main `579aa750333be3df2b7ca23b5c1328962d74a27a`. Current accepted candidate `52fafa61558bc6b85077da0c174498f07ce59ace`. Paths relative to repository root; new artifacts are explicitly identified in TASKS. DER-dependent anchors refer to current pre-correction source and frozen corrected postconditions, not claims of implemented predecessor code.

tools/dev-environments/src/application/dev-agent-startup.mjs::assessHostCapacity,sumOtherReservedMiB,assessAgentCapacity,checkCapacity,admitAgentWorker,freezeAgentManifest,createLiveAgentDeps; dev-slot-startup.mjs::reconcileDevSlot,applyOwnedSlotWorkloads,reconcileOwnedDevSlot (agent plan before mutation, admit after tenant checks, bulk guard); 10 paired CAS and 11 render. Existing host floor 4GiB, allocatable minus requests of bound nonterminal Pods incl init/overhead, pending reservations only. Existing Worker memory profiles lean/fallback, no automatic API increase.

H01/H02: [journal binding](../JOURNAL-CUSTODY.md) and [one shared capacity predicate](../CAPACITY.md). Actual Worker-only `admitAgentWorker` synchronous closure at 350–377, `sumOtherReservedMiB` at 149, `checkCapacity` at 204 and live deps must change together. 13 T01 owns both admission entry paths, not just API. 14 handoff uses same combined check.

**Write collision:** DER04 dev-slot-startup timing, DER01/02 common identity; 14 follows this join. No native build/import in this Change.

**Preservation:** existing legacy API/Next routes, Worker-only profile and default/release graphs, no real provider/game effects. No broad search or redesign delegated; confirm named anchors and predecessor signatures only. Material discrepancy stops affected task.

**DER01 corrected ABI:** `observeV2SessionOwnership({owner,session,processDeps,checkout})` returns state/reason/tilt/forward/incarnation/processesStopped. `pendingSpawn` in existing private v2 session is an unknown/refusal, even if base flags say parked/active; only owning spawn transaction may settle/clear it. Preserve full exact incarnation (scope, PID, ticks, startedAt), original child identity, owner/slot lock and latest same-incarnation publication. Do not introduce independent lease, overwrite pending, or signal/scale on unknown. DER02 adds exact admitted Docker and Pod/container/restart/node tuple; use actual joined result, not an inferred ABI. See current DER01/02 packets.
