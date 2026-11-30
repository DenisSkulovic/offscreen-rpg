# D08-E1-12 | source and ownership map

Inspected main `2fe07fa06fdfd49fb887622329429d2e6867107b`. [Exact P2a–d](../NATIVE-PLANNING.md). New scripts/TS helper are proposed. Existing exact source owners:

| Path / symbol | Responsibility |
| --- | --- |
| `tools/api-integration/test/helpers/api-only-auth.ts::withApiOnlyAuth` | Actual testUtils setup; don't import this test DB-specific host. |
| `apps/api/src/modules/auth/auth.ts::authOptions`, `config.ts::readAuthConfig` | Existing exported native configuration, no new session authority. |
| `packages/identity-persistence/src/auth.ts::user/session/account` | Actual text identity and exact test-owned cleanup. |
| `packages/db/src/config.ts`, `database.ts::createDatabase` | Existing raw Drizzle/pg pool; test-only max1 separate process. |
| `tools/dev-environments/src/rendering/dev-sql-tenant-contract.mjs::deriveDevSqlTenant` | Exact slot DB/role binding. |
| `tools/dev-environments/src/adapters/dev-sql-catalog-probe.mjs::collectDevSqlCatalog` | Existing read-only preconnect observation shape. |
| `tools/dev-environments/src/domain/dev-worktree-registry.mjs::liveDevRegistryRoot/readExistingRegistryV2`, `dev-environment-session.mjs::observeV2SessionOwnership` | Exact current scope and existing slot lock. |
| `tools/dev-environments/src/application/dev-lifecycle.mjs::runScopedDevTiltLaunch/runDevEnvironmentStop` | Sole launch/stop owner, no alternate scale path. |
| `tools/api-integration/test/web-e1-qualification.integration.ts` L1110–1234 | Real RSC observed-request discriminator; no native source-run import. |
| `apps/web/src/features/session/owner-page-boundary.tsx::OwnerCoordinator.mismatch/OwnerPageBoundary` | Existing retirement and safe-entry navigation. |
| `tools/api-integration/tsconfig.json`, package.json | Native helper compilation root, opt-in runner script. |

No live permission. Source proof owner 12; actual A4/A5 separate permission and evidence.
