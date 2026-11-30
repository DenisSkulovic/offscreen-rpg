# LIB-E1-08 | Exact immutable stage seal

**Status:** READY (dependency-gated) per [readiness-01](../committee/readiness-01.md); consume corrected predecessor interfaces; not commissioned. **Baseline:** `20d9adcc20c2c0755ff39b57a5ced09b4a6280b4` (`main`). **Architecture:** [569841a32c7db72fb5f033e7d5916f56961b9d35](../../../../designs/open/library-and-workbench/OWNER-ACCEPTANCE.md). **Integration target:** `implementation/library-and-workbench` only on explicit later commission; isolated `change/lib-e1-08-seal` worktree. [Group register](../README.md).

**Outcome:** Body-bound sealed exact selected candidates and evidence, no scratch or later edit.

**Predecessors:** LIB-E1-07. Verify actual joined source/receipt and postconditions; material drift returns to planner. **Shared ownership/collision:** Workbench file and server entry point after LIB-E1-07.

**Permitted lasting source writes (on later commission only):**

- `packages/domain/library/src/server/workbench.ts`
- `packages/domain/library/src/internal/evidence.ts`
- `packages/domain/library/test/seal-contract.test.mjs`

No production app wiring, legacy migration/cutover, provider credentials/calls, native operation, deployment, destructive cleanup, queue edit or successor commission. Use separate worktree and existing join lock. Independent dependency-gated readiness is preserved; no implementation acceptance or native permission inferred. [TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md). Parent selects exactly one eligible card; serialize cards in this Change. Assigned proof only; no broad suites by default.
