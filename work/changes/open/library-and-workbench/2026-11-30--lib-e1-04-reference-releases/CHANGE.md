# LIB-E1-04 | Governed reference releases and grant control

**Status:** READY (dependency-gated), preserved by [readiness-02](../committee/readiness-02.md); not commissioned. **Baseline:** implementation `5da8aa5effbf6300b89d554a13b5303d9b5aa82b`. **Architecture:** [569841a32c7db72fb5f033e7d5916f56961b9d35](../../../../designs/open/library-and-workbench/OWNER-ACCEPTANCE.md). **Integration target:** `implementation/library-and-workbench` recorded; this Change is not commissioned; isolated `change/lib-e1-04-reference-releases` worktree. [Group register](../README.md).

**Outcome:** Trusted authored genesis/successor/revocation with durable scoped preparation and admission.

**Predecessors:** LIB-E1-03. Verify actual joined source/receipt and postconditions; material drift returns to planner. **Shared ownership/collision:** None beyond serialized integration join.

**Permitted lasting source writes (on later commission only):**

- `packages/domain/library/src/server/reference-releases.ts`
- `packages/domain/library/test/reference-contract.test.mjs`

No production app wiring, legacy migration/cutover, provider credentials/calls, native operation, deployment, destructive cleanup, queue edit or successor commission. Use separate worktree and existing join lock. Independent dependency-gated readiness is preserved; no implementation acceptance or native permission inferred. [TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md). Parent selects exactly one eligible card; serialize cards in this Change. Assigned proof only; no broad suites by default.
