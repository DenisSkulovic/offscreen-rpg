# LIB-E1-09 | Result-bound preparation and atomic adoption

**Status:** Source accepted and archived. Assigned offline tests passed at `f837207f3efa796397c5145cec3539103df7fecc`. Native caller rollback, two sessions, and lost ACK remain NOT RUN. Readiness: [readiness-02](../../../../open/library-and-workbench/committee/readiness-02.md). **Baseline:** implementation `5da8aa5effbf6300b89d554a13b5303d9b5aa82b`. **Architecture:** [569841a32c7db72fb5f033e7d5916f56961b9d35](../../../../../designs/open/library-and-workbench/OWNER-ACCEPTANCE.md). **Integration target:** `implementation/library-and-workbench` recorded; isolated `change/lib-e1-09-prepared-adoption` worktree. [Group register](../../../../open/library-and-workbench/README.md).

**Outcome:** One reserved passage/root preparation and transaction-local sparse root/adoption writes with exact result binding.

**Predecessors:** LIB-E1-05, LIB-E1-07, LIB-E1-08. Verify actual joined source/receipt and postconditions; material drift returns to planner. **Shared ownership/collision:** Publication file shared with LIB-E1-05; serial predecessor.

**Permitted lasting source writes (on later commission only):**

- `packages/domain/library/src/server/publication.ts`
- `packages/domain/library/src/server/index.ts`
- `packages/domain/library/src/server/service.ts`
- `packages/domain/library/test/adoption-contract.test.mjs`

No production app wiring, legacy migration/cutover, provider credentials/calls, native operation, deployment, destructive cleanup, queue edit or successor commission. Use separate worktree and existing join lock. No independent Ready, implementation acceptance or native permission inferred. [TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md). Parent selects exactly one eligible card; serialize cards in this Change. Assigned proof only; no broad suites by default.
