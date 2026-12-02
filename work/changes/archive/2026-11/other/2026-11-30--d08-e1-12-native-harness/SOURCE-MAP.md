# D08-E1-12 | source and ownership map

Original source map at `2fe07fa06fdfd49fb887622329429d2e6867107b`; corrective anchors inspected on main `008f39122f0be8e8f1452cb9727ab26e1698cfd6`. [Exact P2a–d](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/NATIVE-PLANNING.md). New scripts/TS helper are proposed. Existing exact source owners:

| Path / symbol | Responsibility |
| --- | --- |
| `tools/api-integration/test/helpers/api-only-auth.ts::withApiOnlyAuth` | Actual testUtils setup; don't import this test DB-specific host. |
| `apps/api/src/modules/auth/auth.ts::authOptions`, `config.ts::readAuthConfig` | Existing exported native configuration, no new session authority. |
| `packages/identity-persistence/src/auth.ts::user/session/account` | Actual text identity and exact test-owned cleanup. |
| `packages/db/src/config.ts`, `database.ts::createDatabase`; `tools/api-integration/package.json` direct `drizzle-orm` | Existing raw pg pool max1; one `db.$client.connect()` and client-backed Drizzle for authOptions after proceed; no pool query/reconnect. |
| `tools/dev-environments/src/rendering/dev-sql-tenant-contract.mjs::deriveDevSqlTenant` | Exact slot DB/role binding. |
| `tools/dev-environments/src/adapters/dev-sql-catalog-probe.mjs::collectDevSqlCatalog/assertReadOnlyCatalogSql`, `infra/platform/postgres/config.mjs` | Existing fixed read-only psql route and CNPG constants; native private fixed capacity query pre-connect and after opened, no shared adapter edit. |
| `tools/dev-environments/src/domain/dev-worktree-registry.mjs::liveDevRegistryRoot/readExistingRegistryV2`, `dev-environment-session.mjs::observeV2SessionOwnership` | Exact current scope and existing slot lock. |
| `tools/dev-environments/src/application/dev-lifecycle.mjs::runScopedDevTiltLaunch/runDevEnvironmentStop` | Sole launch/stop owner, no alternate scale path. |
| Proposed predecessor `application/d08-zero-barrier.mjs::readD08Inventory/classifyD08Inventory` and `application/d08-ready.mjs::observeD08Ready` (S2/S4a) | Complete raw inventory and same-launch roles-only proof; private 12 observer selects exact API target for both modes, no upstream ABI change. |
| `tools/dev-environments/src/application/dev-status.mjs::parseRemoteRuntimeObservation/readinessFromRemoteObservation/resolveDevImageConfigIds/DEV_RUNTIME_FRESHNESS_ROLES`, `tools/dev-environments/runtime/{status,generation}.mjs` | Exact API Pod command and current loaded/disk readiness; roles array `.find`, no deployment-selected exec. |
| `infra/workloads/chart/{values.yaml,templates/_helpers.tpl}` and `tools/dev-environments/src/rendering/dev-slot-app-graph.mjs::DEV_POD_RUNTIME_RECEIPT_DIR` | Canonical game-api Deployment/Service, container api, labels/selector and runtime receipt directory. |
| `packages/db/migrations/0000_tiny_pandemic.sql` through `0024_terminal_player_auth.sql` | Actual inbound FK map for fixed dependency refusal before revoke/cleanup (P2b); unknown live FK or unexpected dependent row refuses. |
| `tools/api-integration/test/web-e1-qualification.integration.ts` L1110–1234 | Real RSC observed-request discriminator; no native source-run import. |
| `apps/web/src/features/session/owner-page-boundary.tsx::OwnerCoordinator.mismatch/OwnerPageBoundary` | Existing retirement and safe-entry navigation. |
| `tools/api-integration/tsconfig.json`, package.json | Native helper compilation root, opt-in runner script. |

No live permission. Source proof owner 12; actual A4/A5 separate permission and evidence.
