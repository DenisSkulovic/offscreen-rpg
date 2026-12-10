# WVW-10 | Task queue

- **Base SHA:** `26a3e2d2f`; recheck the latest head before dispatch.
- **State:** PLANNED, not commissioned. **Selected task:** none.
- **Contract owners:** [STOR-INV-1 §7.1](../../../../designs/open/library/STORAGE-INVESTIGATION.md#71-shape-and-rules) and [CHANGE](ISSUE.md).
- **Shared locks:** the migration stream (group README) belongs to T02 (registry) and T07 (generation). Manifest dependency blocks and the lockfile belong to the custodian.
- **DAG:** T01 ∥ T02 → T03 → T04 → T05 → T06 → T07.
- **Parallel:** T01 and T02 write disjoint packages and build outputs. Run them in separate worktrees or serially. Everything else is serial, because it shares the Collections `dist/`.
- **Collections locking:** Collections has no erasure, and the root `FOR UPDATE` already serializes every writer of a collection, adoption admission included. So no content scope lock is taken here (STOR-INV-1 §7.1, "Several scopes").

## T01 | Text Versioning codec | PLANNER-READY

- **Depth:** PATCH.
- **Requires:** the commission. The custodian removes `@offscreen/object-storage` from the dependency block.
- **May write:** `packages/foundation/text-versioning/{src,test}/**`, `CONTRACT.md`, `README.md`, and the `package.json` scripts and exports.
- **Must not write:** any other package.
- **Read:** STOR-INV-1 §5.4 and §7.1 "Chain policy"; lab `work/designs/open/library/specimens/storage-lab/codec-probe.mjs` (verified option names: `dictionary`, `ZSTD_c_compressionLevel`, `ZSTD_c_windowLog`, `ZSTD_d_windowLogMax`).
- **Algorithm:** delete `src/encoding/**`, `src/storage/**`, `model.ts`, `revision.ts`, `text-versioning.ts` and the old tests and fixtures. Export from `src/index.ts`:
  - `type ContentEncoding = 'raw' | 'zstd' | 'zstd-delta'`, `interface Frame {encoding, payload: Buffer}`.
  - `MAX_TEXT_BYTES = 8_388_608`.
  - `type ChainPolicy` and `CHAIN_POLICY = {maxDepth: 32, maxReconstructionBytes: 134_217_728, maxChainFactor: 2, maxDependents: 16}`.
  - `digestOf(text)`: the SHA-256 hex of the UTF-8 bytes. It throws `RangeError` when `!text.isWellFormed()` or the text is over the byte cap.
  - `encodeFull(text)`: async `zstdCompress` at level 3. Returns `raw` (the UTF-8 bytes) when the zstd frame is not smaller.
  - `encodeDelta(text, baseText)`: async `zstdCompress` at level 9, with `dictionary: base` and `ZSTD_c_windowLog = max(17, ceil(log2(baseBytes + textBytes + 1)))`.
    - Also set `ZSTD_c_hashLog` and `ZSTD_c_chainLog` to `min(windowLog, 22)`, so a high-entropy multi-MB base is indexed.
  - `deltaAllowed(base: {depth, chainBytes, liveDependents}, textBytes, policy = CHAIN_POLICY)`:
    - `liveDependents < maxDependents`;
    - `depth + 1 ≤ maxDepth`;
    - `(depth + 2) × textBytes ≤ maxReconstructionBytes`.
  - `acceptDelta(base, textBytes, deltaBytes, fullBytes?, policy = CHAIN_POLICY)`:
    - `base.chainBytes + deltaBytes ≤ maxChainFactor × textBytes`;
    - and either `deltaBytes × 4 < textBytes`, or `deltaBytes < fullBytes`. The caller encodes the full frame only when the first condition fails.
  - `decodeChain(framesRootFirst, expectedDigest)`:
    - async decode with `ZSTD_d_windowLogMax: 27`. Each delta uses the previous text as its dictionary.
    - Verify the digest.
    - Throw `CorruptContentError` when a delta is first, a frame is empty, decoding fails or the digest mismatches.
  - **`decodeFrom(baseText, framesAfterBase, expectedDigest)`:** the same decoding, starting from an already decoded ancestor.
  - **Admission.** Any encode or decode whose input exceeds 1 MiB takes one of 4 per-process permits. With more than 64 waiters it throws `CodecBusyError` and does not queue.
- **Test:** `pnpm --filter @offscreen/text-versioning test`, from the repository root.
  - Round trip of `raw`, `zstd` and a 3-step chain, plus `decodeFrom`.
  - An 8 MiB text with one 200-character edit gives a delta under 4 KiB.
  - The policy boundary table: depth 31→32 allowed, 32→33 refused; dependents 15/16; the 128 MiB product; chain 2×; a custom policy with `maxDependents: 0` refuses every delta.
- **Negative:** a flipped payload byte, a wrong digest, a delta-first chain and a lone-surrogate text are each refused. The 65th waiter gets `CodecBusyError`.
- **Stop:** Node lacks async zstd or the `dictionary` option.
- **Receipt:** the diff, the test output and the delta size.

## T02 | Collections relations and registry | PLANNER-READY

- **Depth:** PATCH.
- **Requires:** the commission.
- **May write:** `document-collections/src/db/tables.ts`, `test/unit/tables.test.ts`, `tools/db-migrations/src/registry/collections.ts`, `tools/db-migrations/test/schema-registry-identity.test.ts`.
- **Read:** `tables.ts:30–45` (`customType`) and `:197–310`; `registry/collections.ts:1–10`; `schema-registry-identity.test.ts:85–95`; STOR-INV-1 §7.1 shape.
- **Algorithm:** remove `documentBody` and `documentSearchChunk`, both from the tables and from the registry re-export and identity list. Add the following, with explicit snake_case names in the existing style, then export them from the registry and the identity list:
  - `bytea = customType<{data: Buffer}>`.
  - **`collectionContent`:**
    - columns: `collection_id uuid` (FK `document_collection`, restrict), `digest` (hex64 CHECK), `encoding text` (CHECK in raw, zstd, zstd-delta), `base_digest text` null, `depth smallint` (CHECK 0..32), `chain_bytes integer` (≥ 0), `byte_length integer` (CHECK 0..`MAX_BODY_BYTES`), `payload bytea not null`;
    - CHECK `(encoding = 'zstd-delta') = (base_digest is not null)`, and `base_digest is not null or depth = 0`;
    - PK `(collection_id, digest)`;
    - FK `(collection_id, base_digest)` → itself, `NO ACTION`;
    - partial index `(collection_id, base_digest) WHERE base_digest IS NOT NULL`.
  - **`collectionSearchText`:** `(collection_id, digest)` PK, FK → `collection_content` restrict; `text text not null`; `utf8_bytes` CHECK `= octet_length(text)`; trigram GIN on `text`.
  - **`collectionSearchChunk`:** `(collection_id, digest, chunk_ordinal)` PK, FK → `collection_search_text` `ON DELETE CASCADE`; `start_cp`, `end_cp` with the existing bounds CHECK; `tsv` with GIN.
  - **`collectionIndexedEdition`:** `(collection_id, edition)` PK, FK → `collection_edition` restrict, `mode text not null` CHECK in (`eager`, `on-demand`) (OD-W10-1).
  - **`collectionDocumentVersion`:** replace the body FK with `(collection_id, body_sha256)` → `collection_content(collection_id, digest)`, and the body index with `(collection_id, body_sha256)`.
- **Test:** `tables.test.ts` asserts the table, constraint and index names.
- **Negative:** none assigned. T07's native suite owns it.
- **Stop:** the build fails outside the source files T03–T06 change.

## T03 | Content store module | PLANNER-READY

- **Depth:** PATCH (lock order).
- **Requires:** T01, T02. The custodian adds `@offscreen/text-versioning: workspace:*` to Collections.
- **May write:** `src/content/content.ts`, `test/unit/content.test.ts`.
- **Read:** T01 exports; STOR-INV-1 §7.1 "Write" and "Read"; `src/operations.ts` `Tx`.
- **Algorithm:**
  - **`readTexts(tx, collectionId, digests)`** returns `Map<digest, string>`.
    1. Take hits from `collection_search_text`.
    2. For the misses, run one recursive CTE `c(root, digest, base_digest, encoding, payload, lvl)` seeded from `collection_content` (`collection_id = $1 and digest = any($2)`). Join `k.collection_id = $1 and k.digest = c.base_digest`, with `lvl < 32`. Return root, digest, encoding, payload and level.
    3. Per root, order the frames root-first (`lvl` descending). The deepest row must have a null base.
    4. Decode the roots in ascending chain length, keeping a per-call memo of decoded texts (up to 64 MiB, evicting the oldest). For each root, start from its nearest memoized ancestor with `decodeFrom`, otherwise from the chain's root frame with `decodeChain`.
    5. A missing root, or a chain longer than 33 rows, is `CorruptContentError`.
  - **`writeContents(tx, collectionId, items: {digest, text, baseDigest?}[], policy = CHAIN_POLICY)`.** The caller already holds the collection root `FOR UPDATE`.
    1. Deduplicate items and drop the digests already present.
    2. Read the bases in one `SELECT digest, depth, chain_bytes … WHERE collection_id = $1 AND digest = ANY($2)`. There is no row lock: the root `FOR UPDATE` serializes writers, and `game_runtime` has no `UPDATE` on `collection_content`, which every row lock requires (STOR-INV-1 §7.1 Write).
    3. Count live dependents per base (`GROUP BY base_digest`).
    4. Get base texts with `readTexts`.
    5. Per item, if the base row exists, `deltaAllowed` holds, and `acceptDelta` holds after `encodeDelta`, write `zstd-delta` with `depth + 1` and `chainBytes + delta`. Otherwise write `encodeFull` with depth 0.
    6. Count batch-local dependents as you go.
    7. `INSERT … ON CONFLICT DO NOTHING`, setting `byte_length = Buffer.byteLength(text)`.
- **Test:** unit tests of chain grouping, frame ordering, memo reuse and the policy decision, using a fake row set.
- **Negative:** a chain whose deepest row has a non-null base throws `CorruptContentError`.
- **Stop:** the policy needs a value that is not in `ChainPolicy`.

## T04 | Edit, managed and adoption write paths | PLANNER-READY

- **Depth:** PATCH (transaction).
- **Requires:** T03.
- **May write:** `src/documents/edit.ts`, `src/search/indexed-text.ts`, `src/adoption/require-adoptable-edition.ts`, `test/unit/documents.test.ts`.
- **Read:** `edit.ts` `commitEdit` (L143–270), `planChanges` (L297–371), `insertBodies`/`insertChunks` (L419–480); `require-adoptable-edition.ts`; STOR-INV-1 §7.1 "Search".
- **Algorithm:**
  - **Plan bodies.** Change `plan.bodies` to `{body, baseDigest?}`. A `create` has no base. An `edit` with a new body uses `current.bodySha256` as its base when that differs from the new digest.
  - **Content write.** Step 7 becomes `writeContents`.
  - **`indexed-text.ts`.**
    - Move the `insertChunks` SQL here. It inserts into `collection_search_text` and `collection_search_chunk` with `collection_id`.
      - `ensureIndexed(tx, collectionId, Map<digest, text | undefined>)`: skip present rows; read any missing text with `readTexts`.
    - `pruneIndexed(tx, collectionId, digests)` deletes a text row only when:
      - no open version has that digest, and
      - no version with that digest covers an `eager` edition in `collection_indexed_edition` (`from_edition ≤ e.edition` and (`to_edition` is null or `to_edition > e.edition`)).
  - **After step 8** (intervals and opens): `ensureIndexed` the digests of `plan.opens`, using texts from `plan.bodies` (a restore has none). Then `pruneIndexed` the digests of `plan.closes`.
  - **Adoption.** After the existing checks in `requireAdoptableEdition`:
    - Sum the `byte_length` of the edition's digests that are not yet indexed.
      - **≤ 64 MiB and ≤ 500 bodies:** insert the pin with `mode = 'eager'` (`ON CONFLICT DO NOTHING`), then `ensureIndexed` those digests.
      - **Larger:** insert `mode = 'on-demand'` and index nothing. The edition stays fully searchable through the on-demand path (OD-W10-1).
    - **Work bound:** the root lock is held for at most 64 MiB of decoding and indexing. Adopting the head edition, the common case, indexes nothing new.
    - **Failure contract:** `CodecBusyError`, `CorruptContentError` and statement errors are thrown, not mapped. That rolls back the caller's transaction (the Stories configuration write), which the caller retries or reports as it does any failure. The result type stays `ok | not-available`, and Stories needs no change.
    - Update the doc comment from "does no object work" to "records the pin and indexes it".
  - Remove `insertBodies` and `insertChunks`.
- **Test:** the package unit tests, with `documents.test.ts` updated for the plan shape.
- **Negative:** none here; the native T07 cases (prune keeps adopted, replay, adoption error rollback) own it.
- **Stop:** an edit path that writes a body outside `commitEdit`.

## T05 | Reads and edition filesystem | PLANNER-READY

- **Depth:** PATCH.
- **Requires:** T04.
- **May write:** `src/editions/read.ts`, `src/adapters/mastra-filesystem/edition-filesystem.ts`, and their unit tests.
- **Read:** the `read.ts` `documentBody` joins (L168–173 and L226–232, joined on `sha256` alone today); `edition-filesystem.ts` L56–75 (`inReadTransaction`) and L82–145; T03 `readTexts`.
- **Algorithm:**
  - Every `utf8Bytes` join becomes `collectionContent.byteLength`, joined on **`(collection_id, digest) = (cdv.collection_id, cdv.body_sha256)`**.
  - Every `text` read selects the digest and then calls `readTexts` for that single digest. Range and UTF-16 semantics are unchanged.
  - `search/history.ts` has no body join and is not changed.
- **Test:** the package unit tests.
- **Negative:** T07 native reads of a delta version are byte-exact.
- **Stop:** any read that needs bytes from another collection.

## T06 | Ranked search and grep, indexed and on demand | PLANNER-READY

- **Depth:** PATCH.
- **Requires:** T05.
- **May write:** `src/search/search.ts`, `src/adapters/mastra-filesystem/grep.ts`, `src/adapters/mastra-filesystem/edition-filesystem.ts` (transaction options only), `test/unit/{search,grep-provider}.test.ts`.
- **Read:** `search.ts` `buildContentStatement` (L234–272), `searchDocuments` (L340–430), `localizeLine` (L327) and `rankWorkingBodies` (L495–520); `grep.ts` `buildCandidateWhere` (L141), `buildPageQuery` (L193–255), `scanPages` (L302) and `grepEdition` (L363); STOR-INV-1 §7.1 "Search".
- **Algorithm:**
  - **One snapshot.** `searchDocuments` and `inReadTransaction` open `db.transaction(fn, {isolationLevel: 'repeatable read'})`, so the indexed check and every later page see one snapshot, and a concurrent edit's prune can never cause a miss.
    - `grepEdition` asserts `current_setting('transaction_isolation') = 'repeatable read'` and throws otherwise. WVW-07's overlay uses the same rule.
    - **`authorize` rule.** Inside these transactions, `authorize` may take only `FOR SHARE` or `FOR KEY SHARE` row locks, never `lockRoot` or `FOR UPDATE`. Today's `authorizeRead` (`read.ts:57–66`, grant `FOR SHARE`) complies. Document the rule on the `authorize` option.
    - **Retry.** A serialization failure is detected as `(error.cause ?? error).code === '40001'`, because Drizzle wraps driver errors. The whole transaction, `authorize` included, is retried once. A second failure is thrown.
  - **`isIndexedEdition(tx, ref)`:** the edition is the head edition, or an `eager` row exists in `collection_indexed_edition`.
  - **Indexed ranked search:** the current statement, reading `collection_search_chunk` and `collection_search_text` joined on `(collection_id, digest = body_sha256)`.
  - **On-demand ranked search** (content mode), under the same `statement_timeout` savepoint (timeout means `incomplete`):
    1. Select in-scope versions (interval and mask) in `path COLLATE "C"`, then `document_id`, order, with `byte_length`.
    2. Take the deterministic prefix of at most 500 bodies and 64 MiB. Any truncation sets `incomplete: true`.
    3. Call `readTexts`, then `rankWorkingBodies(tx, bodies, query)`.
    4. Map each result to a `SearchItem`. Its `line` is `localizeLine(query, chunk, linesBefore)`, where `chunk = chunkTexts(text, chunkBounds(text))[bestChunk]` and `linesBefore` counts newlines before that chunk's start.
    5. Order exactly as indexed search does (score descending, path `C`, `document_id`). The existing keyset cursor applies in memory. Because the prefix is deterministic, later pages rank the same prefix, and `incomplete` repeats on every page.
    6. **Wall-clock deadline.** The same `statementTimeoutMs` is measured from the start of the call. It is checked between decode batches and before ranking. When exceeded, return the items ranked so far, or none, with `incomplete: true`.
  - **Indexed grep:** narrowing and text come from `collection_search_text`.
  - **On-demand grep:**
    - no narrowing (`narrowing = undefined`);
    - the page query selects `byte_length` from `collection_content` and no text;
    - the page fetcher fills text with `readTexts` for the page's digests;
    - `scanPages`, its bounds and `IncompleteReason` are unchanged.
- **Test:** the unit tests: on-demand line localization, cursor ordering, `incomplete` on every page, the wall-clock deadline, and 40001 detection on a wrapped error (retried once, then thrown).
- **Negative:** a non-indexed edition never reads `collection_search_*` (asserted on the built SQL); `grepEdition` in a READ COMMITTED transaction throws.
- **Stop:** changing `GrepEditionResult` or the `incomplete` values.

## T07 | Migration and native qualification | PLANNER-READY

- **Depth:** PATCH, then VERIFY.
- **Requires:** T06, and a merge of the current integration head.
- **May write:**
  - `packages/foundation/db/migrations/**`;
  - `tools/db-migrations/test/fixtures/schema-baseline.json`;
  - `tools/db-migrations/scripts/rolling-guards.test.mjs`;
  - `packages/foundation/db/test/unit/migration-journal.test.ts`;
  - `document-collections/test/integration/*.integration.ts`;
  - `document-collections/test/fixtures/edit-trace.ts`.
- **Read:** the WVW-01 T06 recipe (`work/changes/archive/2026-12/other/2026-12-05--wvw-01-document-collections/TASKS.md` T06); `0003_document_collections.sql:120–127`; `0004_stories.sql:26` (`story_configuration_reference`); the lab `gen.mjs` (operation mix); [PROOF](VERIFICATION.md).
- **Algorithm:**
  1. Run `drizzle-kit generate`. In the generated SQL, place the following after the `CREATE TABLE` statements and before the new version FK and the `DROP TABLE` statements (move generated lines if needed):
     - **(a)** Insert into `collection_content` the distinct `(collection_id, body_sha256)` pairs from versions, joined to `document_body`, as `raw` rows: `convert_to(text, 'UTF8')`, depth 0, `chain_bytes` 0, `byte_length = utf8_bytes`.
     - **(b)** Insert into `collection_indexed_edition` the distinct `(collection_id, edition)` pairs from `story_configuration_reference`, as `eager`. This carries existing adoption pins. Preproduction volumes are small; the migration's own transaction is the bound.
     - **(c)** Insert into `collection_search_text` the digests of open versions and of versions covering a (b) edition, with their text.
     - **(d)** Insert into `collection_search_chunk` the matching `document_search_chunk` rows.
     - `ALTER … payload SET STORAGE EXTERNAL`.
     - `ALTER … text SET COMPRESSION lz4`.
     - `REVOKE UPDATE, DELETE` on `collection_content` and `collection_indexed_edition`.
     - `REVOKE UPDATE` on `collection_search_text` and `collection_search_chunk`, all from `game_runtime`.
  2. Update the baseline, the journal test and the rolling guards.
  3. **Fixture.** `edit-trace.ts` is a seeded generator (mulberry32, seed 20261206):
     - its text is paragraphs of pseudo-words from a seeded 20,000-word syllable vocabulary, and no paragraph is reused;
     - its edit mix is the lab H1 mix (small 35, append 25, insert near start 10, scattered 15, rewrite 7, move 3, delete 5);
     - it produces 1,000 revisions growing from 20 KiB, capped at 160 KiB.

     It is generated at test time and never committed as data.
  4. Port the integration suites to the new relations.
  5. Add the PROOF G02 cases.
- **Test:** PROOF G01 and G02.
- **Stop:**
  - the generated statements cannot be ordered around the backfill;
  - a pre-existing migration diff;
  - the migrate role lacks a privilege;
  - a G02 threshold misses (return to the planner; never weaken it);
  - the rolling-guard test rejects the `DROP TABLE` of `document_body` and `document_search_chunk`.

  The migration runs as one transaction under the stream's runner, holding `ACCESS EXCLUSIVE` on the dropped tables. It assumes no old-version Collections writer is running, which holds in preproduction because there is no production deployment.

  Record it; do not edit 0000–0004.
