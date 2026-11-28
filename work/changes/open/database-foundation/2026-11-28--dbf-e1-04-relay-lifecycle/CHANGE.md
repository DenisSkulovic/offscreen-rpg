# DBF-E1-04 | Relay failure-preserving resource cleanup

**Standing:** READY per [review 01](../READINESS-REVIEW-01.md), preserved by [review 02](../READINESS-REVIEW-02.md). No commission. **Base:** main `b48af7e64ed8d9c818386db034c4b6cafabd244e`; target `implementation/database-foundation`. [Group](../README.md), [source map](../SOURCE-MAP.md#04-worker-relay).

**Outcome:** primary bootstrap/runtime rejection survives secondary cleanup failures; relay/worker settlement precedes SQL pool disposal, even if a cleanup operation rejects. Retain existing abort and Temporal ownership, no control/executor DB use. Own relay bootstrap/runtime local helper and tests only. No SDK, queue, activity, workflow, task routing, SQL, outbox semantics, or external service changes.

[TASKS](TASKS.md), [contract](EXECUTION.md), [proof](PROOF.md). T01 → T02 → T03, one worktree. Offline fake tests only. Parent verifies and archives before joining. No main merge or live commission.
