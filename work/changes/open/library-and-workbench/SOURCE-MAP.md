# LIB-E1 | shared source inventory

**Remote verified baseline:** `32ee651bc613bbf97fcad23a767c288d614f74cc`. Local worktrees unobserved; no source mutation performed. D02 package `packages/domain/library/README.md` is README-only, so new source destinations are selected rather than existing symbols. Existing legacy documents/story owners unchanged. [Canonical contract](../../../../packages/domain/library/CONTRACT.md) · [Schema](../../../../packages/domain/library/SCHEMA.md) · [Construction](CONSTRUCTION.md).

| Actual source / symbol | Verified boundary and construction mapping |
| --- | --- |
| `pnpm-workspace.yaml` | `packages/domain/*` already included. No workspace-glob edit. |
| `packages/foundation/document-versioning/package.json`, `tsconfig.json`, `src/index.ts` | Existing private ESM NodeNext, root-only compiled exports; D02 uses explicit three subpaths, no D01 internals. |
| `packages/foundation/document-versioning/src/model.ts::RevisionRef,Content,DocumentVersioningError` | Exact public tuple documentId/revisionId/generation, Markdown/JSON discriminated content, bounded errors. D02 owns scope and metadata. |
| `packages/foundation/document-versioning/src/document-versioning.ts::DocumentVersioning,create,revise,read,compare` | Injected ObjectStorage, exact parent, no mutable head, four instance permits, exact compare/equality. D02 keeps one service per scope; no per-request adapter or physical key use. |
| `packages/object-storage/src/s3-object-storage.ts::S3ObjectStorage, S3ObjectStorageConfig` | Constructor routing from bucket/prefix plus configured client; default SDK client lacks explicit attempt/request bounds. Trusted D02 composition builds exact bounded client from durable descriptor; no alternate injection. |
| `packages/db/src/database.ts::createDatabase,transaction` and `src/index.ts` | Existing `Database.transaction(policy,run)` and public Transaction type; SQL-only caller tx for admission/adoption, no raw connection or nested transaction. |
| `packages/db/src/transaction/policy.ts::TransactionPolicy`, `validate-policy.ts::validateTransactionPolicy` | Workload, isolation, readOnly, retry, ordered positive timeout budgets. |
| `packages/db/src/transaction/execute.ts::executeManagedTransaction` and `src/telemetry/types.ts::resolveRegisteredOperationName` | Existing managed retry/settlement and registered static labels; extend only constant library names, no identifiers. Existing test `packages/db/test/database-telemetry.test.ts`. |
| `packages/db/package.json` | Drizzle 0.45.2, pg 8.23.0, Zod 4.6.5. DB package remains owner of managed transaction. |
| `tools/db-migrations/src/registry/index.ts` and `registry/story.ts` | Explicit auth/story/admin/qa/outbox partitions; add one library schema-only partition, no fixture import. |
| `tools/db-migrations/test/schema-registry-identity.test.ts::assertRegistry,partitions,terminalNames` | Exact table object/root/partition identity and immutable historical digest. Update actual partition arrays consistently; preserve old fixtures. |
| `tools/db-migrations/package.json`, `README.md` | Kit 0.31.10, generate/check:history/check:schema/test/review:change. Serialize journal and matching terminal snapshot. Do not run database push. |
| `packages/db/test/database.integration.ts` | Existing actual native DB pattern with explicit DATABASE_TEST_URL; not permission to reuse an arbitrary test DB. D02 separate owned target. |
| `packages/documents/src/library-index.ts` and existing legacy Writer lane | Existing object/trie and story runtime remain unchanged, no caller migration or source relocation. |
| `evidence/runs/2026-11-30-document-versioning-e1.md` | Upstream native storage, races, restart, exact reconstruction and cleanup accepted at D01 scope. D02 must compose exact bounded transport and prove its own SQL/namespace/authority. |

Source and proof limitations: local dirty paths and concurrent unmerged branches not observable here; exact new schema Kit output/SDK transport option compatibility/native target receipt not executed. These remain review/qualification obligations. No missing D04/D05/D06 production implementation blocks isolated source construction; real seam adoption prohibited until R01–R05 resolved. No production runtime code, old schema or app caller edit selected. Source anchors here are inspected baseline files; future task destinations in cards are newly selected. Refresh affected source and dependency pins before dispatch; mechanical drift allowed only where semantics unchanged.
