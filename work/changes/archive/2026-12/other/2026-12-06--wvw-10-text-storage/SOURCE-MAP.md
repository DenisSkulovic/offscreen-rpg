# WVW-10 | Source map

Verified on `implementation/domain-wave-v` at `26a3e2d2f` (2026-12-06), Node v24.19.0.

| Anchor | Verified fact | Planned delta |
| --- | --- | --- |
| `packages/foundation/text-versioning/` (`src/` 973 lines: `encoding/{delta,adaptive,physical}.ts`, `storage/{origin,revision-reader}.ts`, `model.ts`, `revision.ts`, `text-versioning.ts`, `index.ts`; 9 test files; `CONTRACT.md`) | No consumer anywhere; depends on `@offscreen/object-storage`; exports `.` only; allowed in the `eslint.config.mjs:90` import list | Replace with codec, policy and admission; drop the object-storage dependency (custodian) |
| `node:zlib` (Node 24.19.0) | `zstdCompress` and `zstdDecompress` (async, thread pool) exist; `dictionary` option; `ZSTD_c_windowLog`, `ZSTD_d_windowLogMax`. Stability 1 | Used by T01 |
| STOR-INV-1 lab `codec-probe.mjs` | Level 9 with windowLog `max(17, ceil(log2(base+target+1)))` gives 822 B in 46 ms for an 8 MiB edit; defaults give 3.2 MB. Output decodes with the reference zstd 1.5.4 CLI | T01 parameters and test |
| `document-collections/src/db/tables.ts:197–245` | `documentBody(sha256 PK, text, utf8_bytes)` plus trigram GIN; `documentSearchChunk(body_sha256, chunk_ordinal, start_cp, end_cp, tsv)` plus GIN; `customType` already in use (`cText`, `tsvector`) | Replaced (T02) |
| `tables.ts:247–310` `collectionDocumentVersion` | `body_sha256` FK → `document_body(sha256)`; index `collection_document_version_body_sha256_idx(body_sha256)` | FK and index become `(collection_id, body_sha256)` → `collection_content` |
| `src/bodies.ts` | `prepareBody` (well-formed, ≤ 8 MiB, sha256), `chunkBounds`, `chunkTexts`, `CHUNK_MAX_CP` 4096 | Kept |
| `src/documents/edit.ts` `commitEdit` (L143–270) | Step 1 root `FOR UPDATE`; step 4 version CAS via `loadOpenVersions`/`planChanges`; step 7 `insertBodies(tx, plan.bodies)` (L419–445) and `insertChunks` (L447–480); step 8 receipt, edition, `closeIntervals`, opens | Step 7 becomes content write plus index maintenance (T04) |
| `planChanges` (L297–371) | `create` pushes body; `edit` closes `current` (has `bodySha256`) and pushes body; `restore` reopens a retained version (no body); `remove` closes | Base digest of an edited body = `current.bodySha256` |
| `src/managed/managed.ts:194` | `commitManaged…` calls `commitEdit` | No separate write path |
| `src/adoption/require-adoptable-edition.ts` | Locks root, checks mode, retired, grant and edition; "does no object work"; called by `@offscreen/stories` `configuration/references.ts` in sorted collection order | Records the indexed edition and indexes its digests (T04) |
| `src/editions/read.ts` L168–173, L226–232; `src/adapters/mastra-filesystem/edition-filesystem.ts` L82–145 | Join `documentBody` on `sha256` alone for `utf8Bytes` and `text`; `inReadTransaction` (L56–75) is READ COMMITTED with `authorize(tx)` first | Join on `(collection_id, digest)`; text through content read (T05); REPEATABLE READ (T06) |
| `src/search/history.ts` | No body join | Unchanged |
| `src/search/search.ts` `buildContentStatement` L234–272, `searchDocuments` L340–430, `rankWorkingBodies` L495–520 | Per-chunk `websearch_to_tsquery` over `document_search_chunk` joined by `body_sha256`; `DEFAULT_SEARCH_TIMEOUT_MS` 10,000; `MAX_WORKING_BODIES` 500; `MAX_WORKING_TOTAL_BYTES` 64 MiB | Indexed vs on-demand branch (T06) |
| `src/adapters/mastra-filesystem/grep.ts` `buildCandidateWhere` L141, `buildPageQuery` L193–255, `scanPages` L302, `grepEdition` L363 | Trigram narrowing on `document_body.text`; pages with a running byte cap; `DEFAULT_MAX_SCAN_BYTES` 64 MiB; `IncompleteReason = 'scan-bytes' \| 'statement-timeout'` | Indexed narrowing on `collection_search_text`; non-indexed pages decode (T06) |
| `packages/foundation/db/migrations/0003_document_collections.sql:120–127` | Least-privilege REVOKEs for `game_runtime` | New relations follow the same pattern (T07) |
| Migration stream | Group README "Shared exclusive writers"; WVW-01 T06 recipe (`drizzle-kit generate`, baseline, journal test, rolling guards); `tools/db-migrations/src/registry/collections.ts:6–7` and `test/schema-registry-identity.test.ts:91–92` name `documentBody` and `documentSearchChunk` | Registry and identity list (T02); generation (T07) |
| `packages/foundation/db/migrations/0004_stories.sql:26` | `story_configuration_reference(collection_id, edition, …)` holds the existing adoption pins | Backfilled into `collection_indexed_edition` (T07) |
| `test/integration/collections.integration.ts:888` (LIB-Q3) | `'The ledger recorded…'.repeat(180)` against snapshots | Replaced (T07) |
| `docs/technical/platform/persistence-and-caching.md:11,23`; `verification-programmes.md:94` | Describe Text Versioning with object storage | Updated at closure |

**Gaps.** None blocking. `drizzle-kit` cannot express `SET COMPRESSION lz4`, `SET STORAGE EXTERNAL` or a data backfill, so T07 adds those by hand to the generated SQL, as 0003 did with its REVOKEs.
