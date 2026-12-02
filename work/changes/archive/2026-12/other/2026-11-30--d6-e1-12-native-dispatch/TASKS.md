# D6-E1-12 | task queue

Planning baseline `c8820f03cc2f787932faf0f8cec1ee6c07b41427`; status CORRECTED (focused re-review pending), no dispatch. Predecessors: D6-E1-11, D6-E1-05, D6-E1-02. Serial T01 → T02. Parent selects exactly one eligible card. [CONTRACT](../../../../../../packages/domain/story-execution/CONTRACT.md) · [SCHEMA](../../../../../../packages/domain/story-execution/SCHEMA.md) · [RECOVERY](../../../../../../packages/domain/story-execution/RECOVERY.md) · [QUALIFICATION](../../../../../../packages/domain/story-execution/QUALIFICATION.md) · [CONSTRUCTION](../../../../open/durable-story-execution/CONSTRUCTION.md)

## T01 | Implement exact native observation and start verification | CORRECTED (re-review pending)

DEPTH=PATCH

Requires: D6-E1-11, D6-E1-05, D6-E1-02; actual verified integration reference and assigned commission.

May write: `apps/agent-worker/src/workloads/narrative/transport.ts` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: CONSTRUCTION §3.2 NativeTransport exact ABI; packages/platform/temporal-runtime/src/client.ts::createClientConnection; packages/domain/storyteller-developer/src/client-primitives.ts::decodeExactStart; RECOVERY §2.

Algorithm: Implement separate discover vs verify (sticky commit between calls), submit only permit callback and observeBound exact native handle. Actual typed not-found/duplicate and canonical raw first event; bounded RPC with no default retries and actual settlement/drain, no latest Run. Return exact observation/snapshot discriminants.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: SDK success handle not binding, malformed/unknown not absence, transport settlement after abort not inferred, no extra native start.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T02 | Compose bounded claim, send, reconcile and ACK | CORRECTED (re-review pending)

DEPTH=PATCH

Requires: T01 exact source postcondition; actual verified integration reference and assigned commission.

May write: `apps/agent-worker/src/workloads/narrative/relay.ts`; `apps/agent-worker/src/workloads/narrative/reconcile.ts` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: CONSTRUCTION §§3.1,3.2 relay,4.2 DueAction; predecessor transport.ts; server exports from D6-E1-11.

Algorithm: Implement runRelayOnce exact claim→init→discover/record→negative reserve/consume or sticky verify→handoff/conditional ACK or bounded defer; at most one start. runReconcileOnce switches observe vs publish action using exact selected result/permit, primary reread then finish if failure, one action only. Track actual dependencies; no lock during RPC.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: Crossed/stale negative no start, expired observation not stranding publication, unknown outcome not success or false ACK.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.
