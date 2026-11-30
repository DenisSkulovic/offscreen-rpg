# LIB-E1-11 | task queue

Base `20d9adcc20c2c0755ff39b57a5ced09b4a6280b4`. Status: PLANNER-READY (dependency-gated; readiness-01, corrected predecessor required); no dispatch. Serial T01 → T02. Predecessors: LIB-E1-01, LIB-E1-02, LIB-E1-03, LIB-E1-04, LIB-E1-05, LIB-E1-06, LIB-E1-07, LIB-E1-08, LIB-E1-09, LIB-E1-10. [Construction contract](../CONSTRUCTION.md) · [Canonical contract](../../../../../packages/domain/library/CONTRACT.md) · [Schema](../../../../../packages/domain/library/SCHEMA.md).

## T01 | Complete compiled package/import and migration boundary tests | PLANNER-READY (dependency-gated; readiness-01, corrected predecessor required)

DEPTH=PATCH

Requires: Change predecessors and refreshed exact baseline.

May write: `packages/domain/library/test/export-closure.test.mjs`, `tools/db-migrations/test/schema-registry-identity.test.ts`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: packages/domain/library/package.json; packages/domain/library/test/tsconfig.json; tools/db-migrations/test/schema-registry-identity.test.ts; PROOF LIB-A1/A7; CONSTRUCTION §1. Required corrected contract: CONSTRUCTION §1.1; SCHEMA §2.2.

Algorithm: Check three entry points and actual compiled graph, test-only fixture route never production, no app/legacy graph edge, exact source table identities and existing migration inventory. No fake environment or prebuilt dist as proof. Run actual clean topological closure, explicit fixture compilation, check declared import graph and actual executable import boundaries, exact migration registry type and schema snapshot; no stale dist rescue.

Test / source gate: Repo root fresh owned worktree: pnpm exec turbo run build --filter=@offscreen/library... --filter=@offscreen/db-migrations... --force && pnpm --filter @offscreen/library run build:fixtures && pnpm --filter @offscreen/db-migrations check:history && pnpm --filter @offscreen/db-migrations check:schema && pnpm --filter @offscreen/db-migrations test.

Negative discriminator: Root/private imports denied, fixture absent production registry, no legacy table/history changed. No fixture table/production import, no root/wildcard/private external imports.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T02 | Complete independent offline discriminators and record limits | PLANNER-READY (dependency-gated; readiness-01, corrected predecessor required)

DEPTH=PATCH

Requires: T01 source receipt and exact preceding postcondition.

May write: `packages/domain/library/test/joint-contract.test.mjs`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: PROOF LIB-A1–A7; CONSTRUCTION §§1–4; packages/domain/library/src/server/index.ts; packages/domain/library/src/internal/effects.ts. Required corrected contract: PROOF §§3.1–3.2; CONSTRUCTION §§1.1,5.2.

Algorithm: Run joined golden, role/path/authority/attempt/capacity/identity transitions on actual source and independent expected bytes; compile fixture with actual package imports. Ensure every native-only obligation remains assigned, no fake authority or fake revision engine as joint proof. Execute actual compiled composeFixture from test-dist/fixtures/composition.js with real DB/authority/factory but no connection for local construction/capture checks; independent literal vectors and bound tests, observer/fault-controller offline finite route. Preserve native NOT RUN.

Test / source gate: Repo root: pnpm --filter @offscreen/library test && pnpm --filter @offscreen/library typecheck && pnpm --filter @offscreen/document-versioning test && pnpm exec turbo run build --filter=@offscreen/db... --force && pnpm --filter @offscreen/db exec node --test dist/test/database-telemetry.test.js.

Negative discriminator: Negative discriminators must exercise actual runtime validation; no provider/network except explicitly bounded local transport loopback. No compile-only proof of runtime composition; no fake native PASS.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.
