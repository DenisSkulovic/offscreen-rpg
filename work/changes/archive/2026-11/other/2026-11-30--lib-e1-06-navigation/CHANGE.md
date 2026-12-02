# LIB-E1-06 | Historical scoped navigation and fresh authorization

**Status:** Source accepted and archived. Assigned offline tests passed at `7b944d6c9070116fc16203b752830098ef14d710`. Native selected-version SQL and the fresh-snapshot race remain NOT RUN. Readiness: [readiness-02](../../../../open/library-and-workbench/committee/readiness-02.md). **Baseline:** implementation `5da8aa5effbf6300b89d554a13b5303d9b5aa82b`. **Architecture:** [569841a32c7db72fb5f033e7d5916f56961b9d35](../../../../../designs/open/library-and-workbench/OWNER-ACCEPTANCE.md). **Integration target:** `implementation/library-and-workbench` recorded; isolated `change/lib-e1-06-navigation` worktree. [Group register](../../../../open/library-and-workbench/README.md).

**Outcome:** Bounded list/browse/find/read/compare and private artifact inspection with exact selected membership and post-I/O authorization.

**Predecessors:** LIB-E1-03, LIB-E1-05. Verify actual joined source/receipt and postconditions; material drift returns to planner. **Shared ownership/collision:** None beyond serialized integration join.

**Permitted lasting source writes (on later commission only):**

- `packages/domain/library/src/internal/selection.ts`
- `packages/domain/library/src/server/navigation.ts`
- `packages/domain/library/src/server/access.ts`
- `packages/domain/library/test/navigation.test.mjs`

No production app wiring, legacy migration/cutover, provider credentials/calls, native operation, deployment, destructive cleanup, queue edit or successor commission. Use separate worktree and existing join lock. Independent dependency-gated readiness is preserved; no implementation acceptance or native permission inferred. [TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md). Parent selects exactly one eligible card; serialize cards in this Change. Assigned proof only; no broad suites by default.
