# D04-E1-05 | ordered task cards

Proposed; predecessor D04-E1-04. All tasks serial within this Change. DEPTH=PATCH, exact target and ownership per CHANGE.md. Parent launches one bounded worker at a time; no discovery/re-architecture. Use selected implementation contracts and actual source anchors; new D04 paths are planned predecessors, not source at planning baseline. Each card ends with compact receipt.

## T01 | Extend registry and identity tests | PROPOSED

- Requires: D04-E1-04. Verified worktree and explicit commission.
- May write: `tools/db-migrations/src/registry/campaign-authority.ts`, `tools/db-migrations/src/registry/index.ts`, `tools/db-migrations/package.json`, `tools/db-migrations/test/schema-registry-identity.test.ts`, `pnpm-lock.yaml`.
- Must not write: other Changes, unlisted source/config, actual host integration, private user data or real provider path.
- Read: `work/changes/open/campaign-scene-authority/CONSTRUCTION.md §2`; `tools/db-migrations/src/registry/index.ts`; `tools/db-migrations/test/schema-registry-identity.test.ts`; `tools/db-migrations/package.json`.
- Algorithm: Add new named partition of 3 actual tables; update explicit positive and all negative partition arrays, preserve frozen baseline hash. Add dependency and only intended lockfile importer. Keep unrelated partitions.
- Test/source gate: Source gate only: exact file/export and decided semantics review; no runtime claim. Final offline build/P01 and assigned native scenario remain downstream.
- Negative: No fx table or older registry identity changed.
- Stop: any material mismatch, unsafe boundary or failed assigned proof; return exact file/symbol and evidence, no speculative workaround.
- Receipt: changed paths, commit/base, source postcondition, exact focused commands/counts if run (otherwise NOT RUN), remaining P02/P07 obligations and stop reason.

## T02 | Generate and verify next actual journal entry | PROPOSED

- Requires: D04-E1-04; T01 source postcondition. Verified worktree and explicit commission.
- May write: `packages/db/migrations/<next generated SQL>`, `packages/db/migrations/meta/<next generated snapshot>`, `packages/db/migrations/meta/_journal.json`.
- Must not write: other Changes, unlisted source/config, actual host integration, private user data or real provider path.
- Read: `work/changes/open/campaign-scene-authority/CONSTRUCTION.md §2`; `tools/db-migrations/drizzle.config.ts`; `packages/db/migrations/meta/_journal.json`; `tools/db-migrations/package.json`.
- Algorithm: Exclusive cross-Design migration writer; refresh current target and prefix; use actual registry generator, inspect append-only 3 tables + named constraints/indexes/FKs. Stop on nonadditive generation or cyclic FK omission. Never reserve index 25 from old baseline.
- Test/source gate: From tools/db-migrations use existing package.json generate/check:schema/check:history scripts at actual HEAD; build registry first with root turbo filter, then pnpm --filter @offscreen/db-migrations test. Preserve exact generated diff. No database migration.
- Negative: Reject changed prefix, old-table alteration, fixture schema, missing C collation/scoped FK or second generation delta.
- Stop: any material mismatch, unsafe boundary or failed assigned proof; return exact file/symbol and evidence, no speculative workaround.
- Receipt: changed paths, commit/base, source postcondition, exact focused commands/counts if run (otherwise NOT RUN), remaining P02/P07 obligations and stop reason.
