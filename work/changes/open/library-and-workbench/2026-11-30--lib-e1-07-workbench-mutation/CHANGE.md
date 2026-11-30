# LIB-E1-07 | Durable mission-private mutation and discard

**Status:** PROPOSED; independent implementation-readiness pending; not commissioned. **Baseline:** `32ee651bc613bbf97fcad23a767c288d614f74cc` (`main`). **Architecture:** [569841a32c7db72fb5f033e7d5916f56961b9d35](../../../../designs/open/library-and-workbench/OWNER-ACCEPTANCE.md). **Integration target:** `implementation/library-and-workbench` only on explicit later commission; isolated `change/lib-e1-07-workbench-mutation` worktree. [Group register](../README.md).

**Outcome:** Exact issued invocation, original pending custody, private versions/pointers and monotonic fencing.

**Predecessors:** LIB-E1-03, LIB-E1-05, LIB-E1-06. Verify actual joined source/receipt and postconditions; material drift returns to planner. **Shared ownership/collision:** None beyond serialized integration join.

**Permitted lasting source writes (on later commission only):**

- `packages/domain/library/src/server/workbench.ts`
- `packages/domain/library/src/internal/evidence.ts`
- `packages/domain/library/src/server/index.ts`
- `packages/domain/library/test/workbench-contract.test.mjs`

No production app wiring, legacy migration/cutover, provider credentials/calls, native operation, deployment, destructive cleanup, queue edit or successor commission. Use separate worktree and existing join lock. No independent Ready, implementation acceptance or native permission inferred. [TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md). Parent selects exactly one eligible card; serialize cards in this Change. Assigned proof only; no broad suites by default.
