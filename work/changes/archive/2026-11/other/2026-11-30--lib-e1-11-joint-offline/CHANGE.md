# LIB-E1-11 | Joined offline source qualification

**Status:** Source accepted and archived. Assigned joint offline proof passed at `344311148fcb04e4080e3f1906ef84c1dc71cedf`. Native LIB-A2–A8 remain NOT RUN. Readiness: [readiness-02](../../../../open/library-and-workbench/committee/readiness-02.md). **Baseline:** implementation `5da8aa5effbf6300b89d554a13b5303d9b5aa82b`. **Architecture:** [569841a32c7db72fb5f033e7d5916f56961b9d35](../../../../../designs/open/library-and-workbench/OWNER-ACCEPTANCE.md). **Integration target:** `implementation/library-and-workbench` recorded; isolated `change/lib-e1-11-joint-offline` worktree. [Group register](../../../../open/library-and-workbench/README.md).

**Outcome:** Maintained offline tests on exact joined source with package graph, migration and pure invariant proof.

**Predecessors:** LIB-E1-01, LIB-E1-02, LIB-E1-03, LIB-E1-04, LIB-E1-05, LIB-E1-06, LIB-E1-07, LIB-E1-08, LIB-E1-09, LIB-E1-10. Verify actual joined source/receipt and postconditions; material drift returns to planner. **Shared ownership/collision:** None beyond serialized integration join.

**Permitted lasting source writes (on later commission only):**

- `packages/domain/library/test/export-closure.test.mjs`
- `tools/db-migrations/test/schema-registry-identity.test.ts`
- `packages/domain/library/test/joint-contract.test.mjs`

No production app wiring, legacy migration/cutover, provider credentials/calls, native operation, deployment, destructive cleanup, queue edit or successor commission. Use separate worktree and existing join lock. Independent dependency-gated readiness is preserved; no implementation acceptance or native permission inferred. [TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md). Parent selects exactly one eligible card; serialize cards in this Change. Assigned proof only; no broad suites by default.
