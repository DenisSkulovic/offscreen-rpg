# LIB-E1-05 | Opening preparation and atomic stage initialization

**Status:** READY (dependency-gated) per [readiness-02](../committee/readiness-02.md); not commissioned. **Baseline:** implementation `5da8aa5effbf6300b89d554a13b5303d9b5aa82b`. **Architecture:** [569841a32c7db72fb5f033e7d5916f56961b9d35](../../../../designs/open/library-and-workbench/OWNER-ACCEPTANCE.md). **Integration target:** `implementation/library-and-workbench` recorded; this Change is not commissioned; isolated `change/lib-e1-05-opening-admission` worktree. [Group register](../README.md).

**Outcome:** Durable original opening scope and dual charge; SQL-only verification and one stage per admitted operation.

**Predecessors:** LIB-E1-03, LIB-E1-04. Verify actual joined source/receipt and postconditions; material drift returns to planner. **Shared ownership/collision:** None beyond serialized integration join.

**Permitted lasting source writes (on later commission only):**

- `packages/domain/library/src/server/publication.ts`
- `packages/domain/library/test/opening-contract.test.mjs`

No production app wiring, legacy migration/cutover, provider credentials/calls, native operation, deployment, destructive cleanup, queue edit or successor commission. Use separate worktree and existing join lock. No independent Ready, implementation acceptance or native permission inferred. [TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md). Parent selects exactly one eligible card; serialize cards in this Change. Assigned proof only; no broad suites by default.
