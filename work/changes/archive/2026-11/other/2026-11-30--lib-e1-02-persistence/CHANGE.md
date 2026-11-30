# LIB-E1-02 | Canonical schema and additive migration

**Status:** Source accepted and archived. Assigned offline proof passed at `43253d7b6d81bef8e068f63f0bc52e36b1aeec54`. Native catalog proof remains NOT RUN. Readiness: [readiness-02](../../../../open/library-and-workbench/committee/readiness-02.md). **Baseline:** implementation `5da8aa5effbf6300b89d554a13b5303d9b5aa82b`. **Architecture:** [569841a32c7db72fb5f033e7d5916f56961b9d35](../../../../../designs/open/library-and-workbench/OWNER-ACCEPTANCE.md). **Integration target:** `implementation/library-and-workbench` recorded; isolated `change/lib-e1-02-persistence` worktree. [Group register](../../../../open/library-and-workbench/README.md).

**Outcome:** Exact 20-table D02 schema, explicit registry identity, additive reviewed migration/journal/snapshot.

**Predecessors:** LIB-E1-01. Verify actual joined source/receipt and postconditions; material drift returns to planner. **Shared ownership/collision:** Migration registry, manifest/lockfile and generated journal serialize across Designs; refresh actual terminal journal before dispatch.

**Permitted lasting source writes (on later commission only):**

- `packages/domain/library/src/persistence/schema.ts`
- `packages/domain/library/src/persistence/index.ts`
- `tools/db-migrations/src/registry/library.ts`
- `tools/db-migrations/src/registry/index.ts`
- `tools/db-migrations/package.json`
- `tools/db-migrations/test/schema-registry-identity.test.ts`
- `pnpm-lock.yaml`
- `packages/db/migrations/ (new SQL and matching new terminal snapshot; _journal.json suffix only)`

No production app wiring, legacy migration/cutover, provider credentials/calls, native operation, deployment, destructive cleanup, queue edit or successor commission. Use separate worktree and existing join lock. No independent Ready, implementation acceptance or native permission inferred. [TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md). Parent selects exactly one eligible card; serialize cards in this Change. Assigned proof only; no broad suites by default.
