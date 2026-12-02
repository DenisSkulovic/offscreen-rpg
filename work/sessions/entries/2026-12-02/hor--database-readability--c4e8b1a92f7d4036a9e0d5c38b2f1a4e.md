# HOR | Database package readability renewal

**When:** 2026-12-02  
**Baseline:** `aa969e9497914b94f112eba13b3c92b3afee2574`  
**Authority:** owner HOR direct-main exception  
**Scope:** `packages/foundation/db` navigation, test layout, narration; semantics and historical `migrations/` SQL unchanged.

## Integrated

- Moved `migrate.ts` / `migrate-cli.ts` → `src/migrations/migrate.ts` and `cli.ts`; `@offscreen/db/migrate` export and release/dev compiled paths updated.
- Tests: `test/unit` (10), `test/integration` (4), `test/typecheck`, `test/fixtures`.
- README: tree, entrypoints, managed vs `database.db` bypass, generation vs execution split, deferred census and Library telemetry items.
- Narration whitespace in migration runner, transaction errors, managed-client lease/drainage.

## Verification

`pnpm --filter @offscreen/db` build/test/typecheck **NOT RUN** (workspace install blocked: missing `@offscreen/game-authority` per lockfile). `git diff --check` clean; `packages/foundation/db/migrations/**` no content delta.

## Remaining

- Direct Drizzle consumer census (deferred).
- Library-specific telemetry `operationName` coupling (deferred).
- Offline package build/tests when workspace deps restored.