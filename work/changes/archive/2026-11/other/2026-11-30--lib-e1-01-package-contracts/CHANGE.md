# LIB-E1-01 | Portable Library package and commitment ABI

**Status:** Source accepted and archived. Assigned offline proof 37/37 pass at `5b2bc077aa740cad6b1f654c4e6e2fb68fff8b32`. Joint LIB-A1 and native proof remain NOT RUN. Readiness: [readiness-02](../../../../open/library-and-workbench/committee/readiness-02.md). **Baseline:** implementation `5da8aa5effbf6300b89d554a13b5303d9b5aa82b`. **Architecture:** [569841a32c7db72fb5f033e7d5916f56961b9d35](../../../../../designs/open/library-and-workbench/OWNER-ACCEPTANCE.md). **Integration target:** `implementation/library-and-workbench` recorded; isolated `change/lib-e1-01-package-contracts` worktree. [Group register](../../../../open/library-and-workbench/README.md).

**Outcome:** Three explicit package entry points; portable validated identity/knowledge/Workbench DTOs; exact domain commitments and golden vectors.

**Predecessors:** none. Verify actual joined source/receipt and postconditions; material drift returns to planner. **Shared ownership/collision:** Library manifest/lockfile; serialize against concurrent dependency changes.

**Permitted lasting source writes (on later commission only):**

- `packages/domain/library/package.json`
- `packages/domain/library/tsconfig.json`
- `packages/domain/library/src/contracts/index.ts`
- `packages/domain/library/src/server/index.ts`
- `packages/domain/library/src/persistence/index.ts`
- `pnpm-lock.yaml`
- `packages/domain/library/src/contracts/identity.ts`
- `packages/domain/library/src/contracts/knowledge.ts`
- `packages/domain/library/src/contracts/workbench.ts`
- `packages/domain/library/src/server/identity-codec.ts`
- `packages/domain/library/src/server/capture.ts`
- `packages/domain/library/test/contracts.test.mjs`
- `packages/domain/library/test/commitments.test.mjs`
- `packages/domain/library/test/export-closure.test.mjs`
- `packages/domain/library/src/server/compatibility-types.ts`

No production app wiring, legacy migration/cutover, provider credentials/calls, native operation, deployment, destructive cleanup, queue edit or successor commission. Use separate worktree and existing join lock. No independent Ready, implementation acceptance or native permission inferred. [TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md). Parent selects exactly one eligible card; serialize cards in this Change. Assigned proof only; no broad suites by default.
