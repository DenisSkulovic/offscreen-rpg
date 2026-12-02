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
- Read: `work/changes/open/campaign-scene-authority/CONSTRUCTION.md §2.1`; `tools/db-migrations/scripts/check-history.mjs::validateHistory`; `tools/db-migrations/scripts/check-schema.mjs::checkSchema`; `tools/db-migrations/scripts/review-change.mjs::runCli`; `packages/db/migrations/meta/_journal.json`.
- Algorithm: Provisional isolated generation only, with coordinator-reserved writer and verified current D04 prefix. Execute §2.1 exact build/generate --name=campaign_authority_e1/history/schema/registry commands and require exact one additive suffix, unchanged prefix SQL/snapshots/journal fields, actual lineage, no old table alteration. Coordinator records prefix and generated SHA/tag/when/SQL/snapshot/build hashes, runs review:change on committed diff. Canonical regeneration is later integration custodian work per §2.1; child must not splice sibling journals or rewrite applied history.
- Test/source gate: Commands in §2.1 from root; offline actual generator, check:history, check:schema, registry tests and after-commit review:change. No DB application. Stop if exact additive delta/no-op or review fails.
- Negative: Reject changed prefix, old-table alteration, fixture schema, missing C collation/scoped FK, second generation delta or assumed sibling index. Preserve separate provisional receipt; no canonical certification.
- Stop: any material mismatch, unsafe boundary or failed assigned proof; return exact file/symbol and evidence, no speculative workaround.
- Receipt: exact prefix SHA, terminal snapshot lineage, full inventory and generated tag/index/when, SQL/snapshot SHA256 and build/commit, review/history/schema/test results, provisional only and remaining P02/P07 canonical requalification.
