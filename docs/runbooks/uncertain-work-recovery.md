# Uncertain work recovery

First response, not an executable repair. The old campaign state machine and rehearsal tools are retired; financial and durable-record guarantees survive. No live query, settlement, retry or restore is authorized by this page.

## Establish exact scope

Identify actual environment, database/role, account and operation/attempt IDs where applicable, exact Temporal namespace/Workflow/Run/Activity identity, relevant source and receipt revision. Do not infer identity from a task queue, current story, log line or client timeout. Keep evidence private/redacted; no raw prompt, token, credential, SQL parameters or customer content in a report.

## Decision tree

| Observation | First response |
| --- | --- |
| Proven unsent, no committed dispatch | Only the authorized owner may release the exact reservation after durable verification. |
| Dispatch committed, provider outcome unknown | Hold exposure and stop further paid admission as applicable. Never resend or refund based on timeout, missing generation ID, grant expiry or window reset. |
| Known provider receipt | Reconcile through the usage owner with exact claim, identity and usage; no manual ledger edits or second charge. |
| COMMIT outcome unknown | Read durable command/receipt identity through the authorized owner; never retry the callback from a guessed rollback. |
| Temporal history or exact run missing | Stop affected execution; reconcile with durable effect records. Do not start a fresh run as a substitute for proof. |
| Exact object missing/corrupt | Fail closed; do not substitute a newer object, cache value or reconstructed guess. |
| Records disagree / cannot observe | Hold, preserve evidence and escalate to the responsible owner. |

The database, Temporal history, immutable object bytes and provider receipt record different facts. A Workflow success is not a database commit; a committed dispatch is not a completed provider response; a result is not publication. Cache is never authority.

## Where recovery belongs

- Usage and the guarded paid path were retired (DB-D01 R6, 2026-12-03) after a read-only custody inspection found no live obligation; no funded path is reachable. A future funded path must restore financial admission, exclusive claims and operator reconciliation before any provider call.
- [Models contract](../../packages/ai/models/CONTRACT.md): provider observation and bounded transport; no blind network retry.
- [Database package](../../packages/foundation/db/README.md#required-behavior) and [durability and recovery](../system/durability-and-recovery.md#required-behavior): known rollback versus unknown commit and transaction cleanup.
- [Temporal infrastructure](../../infra/platform/temporal/README.md) and [Worker](../../apps/worker/README.md): exact execution identity and bounded lifecycle. Graceful probe replacement is not external-effect exactly-once proof.
- [Document Versioning](https://github.com/DenisSkulovic/offscreen-rpg/blob/907db26d5987b5b70ca8cadded2644d4aa0d28fc/packages/foundation/document-versioning/CONTRACT.md): verified immutable exact reads and uncertain write reconciliation.

## Hold, unknown, or escalate

Use a separately reviewed, explicitly authorized operation on the exact owned target when available. If no current safe repair entrypoint exists, record the blocker rather than reconstruct a retired one. Do not touch unrelated grants, rows, workflow histories, slots, object roots or credentials. Restores need a coherent verified checkpoint across applicable durable stores; [restore readiness](release-restore-readiness.md) is not a resume authorization. No automatic restart after restore, no re-send from old workflow state, no erasure of liability.

Previous version: [revision-bound historical record](https://github.com/DenisSkulovic/offscreen-rpg/blob/37b5ca5c62a58a7f2e53dd61590ba792b4a8b1ea/docs/runbooks/uncertain-work-recovery.md).
