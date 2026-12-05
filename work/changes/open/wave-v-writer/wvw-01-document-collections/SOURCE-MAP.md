# WVW-01 | Source map

Observed at `main` `5a11570e9`.

| Anchor | Verified fact | Planned delta |
| --- | --- | --- |
| `packages/platform/document-collections/` | Absent | New package (ESM; exports `.` and `./db`) |
| `packages/platform/authn/package.json` | ESM template with `./db` and `./schemas` exports | Shape reference only |
| `packages/commerce/usage/package.json`, `src/db/` | CJS; `.` and `./db` exports; Drizzle tables re-exported to the registry | Pattern reference |
| `packages/foundation/db/src` | Exports `createDatabase`, `Database`, `readDatabaseConfig`; `./migrate` exports `applyMigrations` | Consumed, not edited |
| `packages/foundation/db/migrations/` | `0000_initial.sql`, `0001_provider_expense_custody.sql` (tail asserts roles `game_migrate`/`game_runtime`) | Add one generated migration |
| `tools/db-migrations/src/registry/index.ts` | `export * from './auth.js'; export * from './usage.js';` | Add `./collections.js` |
| `tools/db-migrations/drizzle.config.ts` | Schema = registry; out = `packages/foundation/db/migrations` | Unchanged |
| `tools/db-migrations/test/{schema-registry-identity.test.ts,fixtures/schema-baseline.json}`, `scripts/rolling-guards.test.mjs`, `packages/foundation/db/test/unit/migration-journal.test.ts` | Updated per migration (precedent `f602aae0c`) | Update |
| `scripts/repo-tools/module-graph.mjs:34` | `ALLOWED_DB_EXPORT_SUBPATHS = ['', 'migrate']` | Unchanged (PD-5) |
| Mastra `@mastra/core/workspace` 1.82.0 | `WorkspaceFilesystem` (`readFile`, `readdir`, `exists`, `stat`→`modifiedAt`, `getInfo`, optional `grep`, optional `resolveAbsolutePath`); `PermissionError` | Implemented read-only |
