# API-E1-16 | inspected source and ownership

Main `579aa750333be3df2b7ca23b5c1328962d74a27a`. Current accepted candidate `52fafa61558bc6b85077da0c174498f07ce59ace`. Paths relative to repository root; new artifacts are explicitly identified in TASKS. DER-dependent anchors refer to current pre-correction source and frozen corrected postconditions, not claims of implemented predecessor code.

tools/dev-environments/src/application/dev-agent-client.mjs::withOwnedAgentExec,buildAgentExecArgs,runAgentCommand; dev-agent-proof-session.mjs::runSession (framed custody); cli/dev-tilt.mjs::runDevAgentCommandCli; domain/dev-environment-session.mjs::parseDevCliArgs; 14 role observation; 15 journal; `apps/api/src/foundation/developer-missions/wire.ts` from 06. New pod helper `apps/api/src/foundation/operator/http-client.ts`, host `tools/dev-environments/src/application/dev-api-foundation-client.mjs`. Never invoke arbitrary kubectl shell or reuse Worker identity for API.

H01/H04: 15 exact bound journal open/append CAS, 14 identity and lifecycle. The fixed helper already supports read-only reconcile; no new HTTP endpoint or arbitrary transport. `proveChangedInputReconcile` is a proof-only host function, uses T02 lock/identity/helper and 18 exact history evidence. Keep normal input-equality gate. [Journal custody](../../../../../designs/archive/api-foundation/implementation-record/JOURNAL-CUSTODY.md).

**Write collision:** 14 CLI/session must join; NEXT legacy host untouched. Helper new file only; no broad Worker exec refactor.

**Preservation:** existing legacy API/Next routes, Worker-only profile and default/release graphs, no real provider/game effects. No broad search or redesign delegated; confirm named anchors and predecessor signatures only. Material discrepancy stops affected task.

**DER01 corrected ABI:** `observeV2SessionOwnership({owner,session,processDeps,checkout})` returns state/reason/tilt/forward/incarnation/processesStopped. `pendingSpawn` in existing private v2 session is an unknown/refusal, even if base flags say parked/active; only owning spawn transaction may settle/clear it. Preserve full exact incarnation (scope, PID, ticks, startedAt), original child identity, owner/slot lock and latest same-incarnation publication. Do not introduce independent lease, overwrite pending, or signal/scale on unknown. DER02 adds exact admitted Docker and Pod/container/restart/node tuple; use actual joined result, not an inferred ABI. See current DER01/02 packets.
