# LIB-E1-11 | task queue

Base `32ee651bc613bbf97fcad23a767c288d614f74cc`. Status: PROPOSED; no dispatch. Serial T01 → T02. Predecessors: LIB-E1-01, LIB-E1-02, LIB-E1-03, LIB-E1-04, LIB-E1-05, LIB-E1-06, LIB-E1-07, LIB-E1-08, LIB-E1-09, LIB-E1-10. [Construction contract](../CONSTRUCTION.md) · [Canonical contract](../../../../../packages/domain/library/CONTRACT.md) · [Schema](../../../../../packages/domain/library/SCHEMA.md).

## T01 | Complete compiled package/import and migration boundary tests | PROPOSED

DEPTH=PATCH

Requires: Change predecessors and refreshed exact baseline.

May write: `packages/domain/library/test/export-closure.test.mjs`, `tools/db-migrations/test/schema-registry-identity.test.ts`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: packages/domain/library/package.json; packages/domain/library/test/tsconfig.json; tools/db-migrations/test/schema-registry-identity.test.ts; PROOF LIB-A1/A7; CONSTRUCTION §1.

Algorithm: Check three entry points and actual compiled graph, test-only fixture route never production, no app/legacy graph edge, exact source table identities and existing migration inventory. No fake environment or prebuilt dist as proof.

Test / source gate: pnpm exec turbo run build --filter=@offscreen/library... --filter=@offscreen/db-migrations...; pnpm --filter @offscreen/db-migrations check:history; pnpm --filter @offscreen/db-migrations check:schema; pnpm --filter @offscreen/db-migrations test.

Negative discriminator: Root/private imports denied, fixture absent production registry, no legacy table/history changed.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T02 | Complete independent offline discriminators and record limits | PROPOSED

DEPTH=PATCH

Requires: T01 source receipt and exact preceding postcondition.

May write: `packages/domain/library/test/joint-contract.test.mjs`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: PROOF LIB-A1–A7; CONSTRUCTION §§1–4; packages/domain/library/src/server/index.ts; packages/domain/library/src/internal/effects.ts.

Algorithm: Run joined golden, role/path/authority/attempt/capacity/identity transitions on actual source and independent expected bytes; compile fixture with actual package imports. Ensure every native-only obligation remains assigned, no fake authority or fake revision engine as joint proof.

Test / source gate: pnpm --filter @offscreen/library test; pnpm --filter @offscreen/library typecheck; pnpm --filter @offscreen/document-versioning test; focused DB telemetry test from LIB-E1-03. Record commands, exact SHA, counts, exit and skipped native gates.

Negative discriminator: Negative discriminators must exercise actual runtime validation; no provider/network except explicitly bounded local transport loopback.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.
