# D6-E1-12 | task queue

Planning baseline `c8820f03cc2f787932faf0f8cec1ee6c07b41427`; status PROPOSED, no dispatch. Predecessors: D6-E1-11, D6-E1-05, D6-E1-02. Serial T01 → T02. Parent selects exactly one eligible card. [CONTRACT](../../../../../packages/domain/story-execution/CONTRACT.md) · [SCHEMA](../../../../../packages/domain/story-execution/SCHEMA.md) · [RECOVERY](../../../../../packages/domain/story-execution/RECOVERY.md) · [QUALIFICATION](../../../../../packages/domain/story-execution/QUALIFICATION.md) · [CONSTRUCTION](../CONSTRUCTION.md)

## T01 | Implement exact native observation and start verification | PROPOSED

DEPTH=PATCH

Requires: D6-E1-11, D6-E1-05, D6-E1-02; actual verified integration reference and assigned commission.

May write: `apps/agent-worker/src/workloads/narrative/transport.ts` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: packages/platform/temporal-runtime/src/client.ts::createClientConnection,namespaceRefusal; packages/domain/storyteller-developer/src/client-primitives.ts::startOptions,assertExactDescription,decodeExactStart; apps/agent-worker/src/client/execution.ts::scoped (contrast); RECOVERY §§1–2; CONSTRUCTION §3 native transport paragraph.

Algorithm: Separate owned client with disabled effective retry and bounded receive; validate namespace against actual admitted ID. Use actual withDeadline/withAbortSignal, track underlying call until settlement; timeout marks unknown, not release. One start exact immutable args, explicit native policy and no follow runs. First event only exact candidate Run, chain and raw canonical JSON argument; no latest or full unbounded history. Distinguish true not-found from positive/unknown.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: Wrong actual identity or raw payload, malformed/oversize/unreadable/archived history, timed-out RPC cannot authorize start/bind; duplicate positive. No retry override or borrower close while unsettled.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T02 | Compose bounded claim, send, reconcile and ACK | PROPOSED

DEPTH=PATCH

Requires: T01 exact source postcondition; actual verified integration reference and assigned commission.

May write: `apps/agent-worker/src/workloads/narrative/relay.ts`; `apps/agent-worker/src/workloads/narrative/reconcile.ts` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: RECOVERY §2 iteration and §3 final paragraph; SCHEMA §3 steps1–4,6; CONSTRUCTION §3 relay paragraph and §4 due observation; packages/outbox/src/managed-relay.ts (02); server factory (11).

Algorithm: One in-flight relay and reconciler iteration, no SQL lock during RPC. Positive fact persists before first-event retrieval; after confirmed reservation consume once, reconcile fresh snapshots, ACK exact current lease only after durable handoff. Backoff or stop poison row; no endless rearm. Bound due reservation before actual native read; publication-only exact result reservation via trusted recovery closure. Stop claims on drain and retain unsettled calls.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: Lost response/unknown commit not blind resend; park prevents late send effects, stale ACK zero; no new native start for bound/parked; no effect/tool on publication recovery.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.
