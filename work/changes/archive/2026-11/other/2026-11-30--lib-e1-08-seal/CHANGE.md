# LIB-E1-08 | Exact immutable stage seal

**Status:** Source accepted and archived. Assigned offline tests passed at `4bb19dbec7e83288d20f18f5e9a98ddc4ae79fd3`. Native revocation during off-lock I/O remains NOT RUN. Readiness: [readiness-02](../../../../open/library-and-workbench/committee/readiness-02.md). **Baseline:** implementation `5da8aa5effbf6300b89d554a13b5303d9b5aa82b`. **Architecture:** [569841a32c7db72fb5f033e7d5916f56961b9d35](../../../../../designs/open/library-and-workbench/OWNER-ACCEPTANCE.md). **Integration target:** `implementation/library-and-workbench` recorded; isolated `change/lib-e1-08-seal` worktree. [Group register](../../../../open/library-and-workbench/README.md).

**Outcome:** Body-bound sealed exact selected candidates and evidence, no scratch or later edit.

**Predecessors:** LIB-E1-07. Verify actual joined source/receipt and postconditions; material drift returns to planner. **Shared ownership/collision:** Workbench file and server entry point after LIB-E1-07.

**Permitted lasting source writes (on later commission only):**

- `packages/domain/library/src/server/workbench.ts`
- `packages/domain/library/src/internal/evidence.ts`
- `packages/domain/library/test/seal-contract.test.mjs`

No production app wiring, legacy migration/cutover, provider credentials/calls, native operation, deployment, destructive cleanup, queue edit or successor commission. Use separate worktree and existing join lock. Independent dependency-gated readiness is preserved; no implementation acceptance or native permission inferred. [TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md). Parent selects exactly one eligible card; serialize cards in this Change. Assigned proof only; no broad suites by default.
