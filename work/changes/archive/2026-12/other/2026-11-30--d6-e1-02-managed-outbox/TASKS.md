# D6-E1-02 | task queue

Planning baseline `c8820f03cc2f787932faf0f8cec1ee6c07b41427`; status READY per pass 01; commission separate. Predecessors: none. Serial T01. Parent selects exactly one eligible card. [CONTRACT](../../../../../../packages/domain/story-execution/CONTRACT.md) · [SCHEMA](../../../../../../packages/domain/story-execution/SCHEMA.md) · [RECOVERY](../../../../../../packages/domain/story-execution/RECOVERY.md) · [QUALIFICATION](../../../../../../packages/domain/story-execution/QUALIFICATION.md) · [CONSTRUCTION](../../../../open/durable-story-execution/CONSTRUCTION.md)

## T01 | Add managed relay subpath | READY

DEPTH=PATCH

Requires: none; actual verified integration reference and assigned commission.

May write: `packages/outbox/package.json`; `packages/outbox/src/managed-relay.ts` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: packages/outbox/src/relay.ts::createOutbox; packages/outbox/src/schema.ts::outbox; packages/outbox/src/enqueue.ts::Notice; packages/db/src/database.ts::transaction; CONSTRUCTION §1 managed-outbox paragraph.

Algorithm: Implement selected createManagedOutbox with short managed claim, current, ACK and defer. Use exact topic and DB time, returning actual expiry/affected count. No transaction or lock across RPC. Separate API, unchanged existing relay and enqueue.

Test / source gate: pnpm exec turbo run build --filter=@offscreen/outbox... && pnpm --filter @offscreen/outbox typecheck; native concurrency in 15.

Negative discriminator: Empty/wrong topic, expired or reclaimed lease, wrong op and delivered row never ACK/defer; zero affected returns stale.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.
