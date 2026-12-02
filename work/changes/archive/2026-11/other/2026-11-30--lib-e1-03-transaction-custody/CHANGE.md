# LIB-E1-03 | Shared bounded transaction, authority and effect primitives

**Status:** Source accepted and archived. Assigned offline gates passed at `a42b4eb93c5cfa048f90bedafb3374257a25197d`. Joint and native proof remain NOT RUN. Readiness: [readiness-02](../../../../open/library-and-workbench/committee/readiness-02.md). **Baseline:** implementation `5da8aa5effbf6300b89d554a13b5303d9b5aa82b`. **Architecture:** [569841a32c7db72fb5f033e7d5916f56961b9d35](../../../../../designs/open/library-and-workbench/OWNER-ACCEPTANCE.md). **Integration target:** `implementation/library-and-workbench` recorded; isolated `change/lib-e1-03-transaction-custody` worktree. [Group register](../../../../open/library-and-workbench/README.md).

**Outcome:** Mandatory authority ABI, registered managed policies, exact budget and scope binding, bounded permit/recovery transitions.

**Predecessors:** LIB-E1-01, LIB-E1-02. Verify actual joined source/receipt and postconditions; material drift returns to planner. **Shared ownership/collision:** DB telemetry allowlist/test and library server index; serialize changes to shared paths.

**Permitted lasting source writes (on later commission only):**

- `packages/domain/library/src/server/access.ts`
- `packages/domain/library/src/server/index.ts`
- `packages/domain/library/src/internal/transaction.ts`
- `packages/db/src/telemetry/types.ts`
- `packages/db/test/database-telemetry.test.ts`
- `packages/domain/library/src/internal/context.ts`
- `packages/domain/library/src/internal/capacity.ts`
- `packages/domain/library/test/capacity.test.mjs`
- `packages/domain/library/src/internal/namespace.ts`
- `packages/domain/library/test/namespace.test.mjs`
- `packages/domain/library/test/transport.test.mjs`
- `packages/domain/library/src/internal/effects.ts`
- `packages/domain/library/test/effects.test.mjs`

No production app wiring, legacy migration/cutover, provider credentials/calls, native operation, deployment, destructive cleanup, queue edit or successor commission. Use separate worktree and existing join lock. No independent Ready, implementation acceptance or native permission inferred. [TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md). Parent selects exactly one eligible card; serialize cards in this Change. Assigned proof only; no broad suites by default.
