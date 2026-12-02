# LIB-E1-10 | Private contract-faithful SQL fixture authority

**Status:** Source accepted and archived. Assigned fixture compile and golden-vector check passed at `42c75a3597743f7ea9573fd44b0c14ee5e7429d5`. Native allocation races, SQL rollback, and lost ACK remain NOT RUN. Readiness: [readiness-02](../../../../open/library-and-workbench/committee/readiness-02.md). **Baseline:** implementation `5da8aa5effbf6300b89d554a13b5303d9b5aa82b`. **Architecture:** [569841a32c7db72fb5f033e7d5916f56961b9d35](../../../../../designs/open/library-and-workbench/OWNER-ACCEPTANCE.md). **Integration target:** `implementation/library-and-workbench` recorded; isolated `change/lib-e1-10-fixture-authority` worktree. [Group register](../../../../open/library-and-workbench/README.md).

**Outcome:** Test-only bounded authoritative tables, exact intent/invocation/consultation/body/result bindings and atomic selector caller.

**Predecessors:** LIB-E1-03, LIB-E1-05, LIB-E1-06, LIB-E1-07, LIB-E1-08, LIB-E1-09. Verify actual joined source/receipt and postconditions; material drift returns to planner. **Shared ownership/collision:** Library package manifest/lockfile and private test compilation route.

**Permitted lasting source writes (on later commission only):**

- `packages/domain/library/test/fixtures/schema.ts`
- `packages/domain/library/test/tsconfig.json`
- `packages/domain/library/package.json`
- `pnpm-lock.yaml`
- `packages/domain/library/test/fixtures/authority.ts`
- `packages/domain/library/test/fixtures/admission.ts`
- `packages/domain/library/test/fixtures/mission.ts`
- `packages/domain/library/test/fixtures/publication.ts`
- `packages/domain/library/test/fixtures/composition.ts`
- `packages/domain/library/test/fixtures/fault-controller.ts`

No production app wiring, legacy migration/cutover, provider credentials/calls, native operation, deployment, destructive cleanup, queue edit or successor commission. Use separate worktree and existing join lock. No independent Ready, implementation acceptance or native permission inferred. [TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md). Parent selects exactly one eligible card; serialize cards in this Change. Assigned proof only; no broad suites by default.
