# WVW-10 | Task queue

- **Base SHA:** `26a3e2d2f`; recheck the latest head before dispatch.
- **State:** PLANNED, not commissioned. **Selected task:** none.
- **Contract owners:** [STOR-INV-1 §7.1](../../../../designs/open/library/STORAGE-INVESTIGATION.md#71-shape-and-rules) and [CHANGE](CHANGE.md).
- **Shared locks:** the migration stream (group README) is T07 only. Manifest dependency blocks and the lockfile belong to the custodian.
- **DAG:** T01 ∥ T02 → T03 → T04 → T05 → T06 → T07.
- **Parallel:** T01 and T02 write disjoint packages and build outputs. Run them in separate worktrees or serially. Everything else is serial, because it shares the Collections `dist/`.

## T01 | Text Versioning codec | PLANNER-READY

- **Depth:** PATCH.
- **Requires:** the commission. The custodian removes `@offscreen/object-storage` from the dependency block.
- **May write:** `packages/foundation/text-versioning/{src,test}/**`, `CONTRACT.md`, `README.md`, and the `package.json` scripts and exports.
- **Must not write:** any other package.
- **Read:** STOR-INV-1 §5.4 and §7.1 "Chain policy"; lab `specimens/storage-lab/codec-probe.mjs`; Node 24 `zlib` zstd documentation.
- **Algorithm:** delete `src/encoding/**`, `src/storage/**`, `model.ts`, `revision.ts`, `text-versioning.ts` and the old tests and fixtures. Export from `src/index.ts`:
  - `type ContentEncoding = 'raw' | 'zstd' | 'zstd-delta'`, `interface Frame {encoding, payload: Buffer}`.
  - `MAX_TEXT_BYTES = 8_388_608` and `CHAIN_POLICY = {maxDepth: 32, maxReconstructionBytes: 134_217_728, maxChainFactor: 2, maxDependents: 16}`.
  - `digestOf(text)`: the SHA-256 hex of the UTF-8 bytes. It throws `RangeError` when `!text.isWellFormed()` or the text is over the byte cap.
  - `encodeFull(text)`: async `zstdCompress` at level 3. Returns `raw` (the UTF-8 bytes) when the zstd frame is not smaller.
  - `encodeDelta(text, baseText)`: async `zstdCompress` at level 9, with `dictionary: base` and `ZSTD_c_windowLog = max(17, ceil(log2(baseBytes + textBytes + 1)))`.
  - `deltaAllowed(base: {depth, chainBytes, liveDependents}, textBytes)`:
    - `liveDependents < 16`;
    - `depth + 1 ≤ 32`;
    - `(depth + 2) × textBytes ≤ 128 MiB`.
  - `acceptDelta(base, textBytes, deltaBytes, fullBytes?)`:
    - `base.chainBytes + deltaBytes ≤ 2 × textBytes`;
    - and either `deltaBytes × 4 < textBytes`, or `deltaBytes < fullBytes`. The caller encodes the full frame only when the first condition fails.
  - `decodeChain(framesRootFirst, expectedDigest)`:
    - async decode with `ZSTD_d_windowLogMax: 27`. Each delta uses the previous text as its dictionary.
    - Verify `digestOf(result) === expectedDigest`.
    - Throw `CorruptContentError` when a delta is first, a frame is empty, decoding fails or the digest mismatches.
  - **Admission.** Any encode or decode whose input exceeds 1 MiB takes one of 4 per-process permits. With more than 64 waiters it throws `CodecBusyError` and does not queue.
- **Test:** `pnpm --filter @offscreen/text-versioning test`, from the repository root.
  - Round trip of `raw`, `zstd` and a 3-step chain.
  - An 8 MiB text with one 200-character edit gives a delta under 4 KiB.
  - The policy boundary table: depth 31→32 allowed, 32→33 refused; dependents 15/16; the 128 MiB product; chain 2×.
- **Negative:** a flipped payload byte, a wrong digest, a delta-first chain and a lone-surrogate text are each refused. The 65th waiter gets `CodecBusyError`.
- **Stop:** Node lacks async zstd or the `dictionary` option.
- **Receipt:** the diff, the test output and the delta size.

## T02 | Collections relations | PLANNER-READY

- **Depth:** PATCH.
- **Requires:** the commission.
- **May write:** `document-collections/src/db/tables.ts`, `test/unit/tables.test.ts`.
- **Read:** `tables.ts:30–45` (`customType`) and `:197–310`; STOR-INV-1 §7.1 shape.
- **Algorithm:** remove `documentBody` and `documentSearchChunk`. Add the following, with explicit snake_case names in the existing style:
  - `bytea = customType<{data: Buffer}>`.
  - **`collectionContent`:**
    - columns: `collection_id uuid` (FK `document_collection`, restrict), `digest` (hex64 CHECK), `encoding text` (CHECK in raw, zstd, zstd-delta), `base_digest text` null, `depth smallint` (CHECK 0..32), `chain_bytes integer` (≥ 0), `byte_length integer` (CHECK 0..`MAX_BODY_BYTES`), `payload bytea not null`;
    - CHECK `(encoding = 'zstd-delta') = (base_digest is not null)`, and `depth = 0` when there is no base;
    - PK `(collection_id, digest)`;
    - FK `(collection_id, base_digest)` → itself, `NO ACTION`;
    - partial index `(collection_id, base_digest) WHERE base_digest IS NOT NULL`.
  - **`collectionSearchText`:** `(collection_id, digest)` PK, FK → `collection_content` restrict; `text text not null`; `utf8_bytes` CHECK `= octet_length(text)`; trigram GIN on `text`.
  - **`collectionSearchChunk`:** `(collection_id, digest, chunk_ordinal)` PK, FK → `collection_search_text` `ON DELETE CASCADE`; `start_cp`, `end_cp` with the existing bounds CHECK; `tsv` with GIN.
  - **`collectionIndexedEdition`:** `(collection_id, edition)` PK, FK → `collection_edition` restrict.
  - **`collectionDocumentVersion`:** replace the body FK with `(collection_id, body_sha256)` → `collection_content(collection_id, digest)`, and the body index with `(collection_id, body_sha256)`.
- **Test:** `tables.test.ts` asserts the table, constraint and index names.
- **Negative:** none assigned. T07's native suite owns it.
- **Stop:** the build fails outside the files T03–T06 will change. Leave those errors for T03–T06.

## T03 | Content store module | PLANNER-READY

- **Depth:** PATCH (lock order).
- **Requires:** T01, T02. The custodian adds `@offscreen/text-versioning: workspace:*` to Collections.
- **May write:** `src/content/content.ts`, `test/unit/content.test.ts`.
- **Read:** T01 exports; STOR-INV-1 §7.1 "Write" and "Read"; `src/operations.ts` `Tx`.
- **Algorithm:**
  - **`readTexts(tx, collectionId, digests)`** returns `Map<digest, string>`.
    1. Select hits from `collection_search_text`.
    2. For the misses, run one recursive CTE `c(root, digest, base_digest, encoding, payload, lvl)` seeded from `collection_content` (`collection_id = $1 and digest = any($2)`). Join `k.collection_id = $1 and k.digest = c.base_digest`, with `lvl < 32`.
    3. Group by root and order by `lvl` descending. The frames run root-first, and their last row must have a null base.
    4. Call `decodeChain`. A missing root, or a chain longer than 33 rows, is `CorruptContentError`.
  - **`writeContents(tx, collectionId, items: {digest, text, baseDigest?}[])`**:
    1. Deduplicate items and drop the digests already present.
    2. Lock bases in one `SELECT digest, depth, chain_bytes … WHERE collection_id = $1 AND digest = ANY($2) ORDER BY digest FOR NO KEY UPDATE`.
    3. Count live dependents per base (`GROUP BY base_digest`).
    4. Get base texts with `readTexts`.
    5. Per item, if the base row exists, `deltaAllowed` holds, and `acceptDelta` holds after `encodeDelta`, write `zstd-delta` with `depth + 1` and `chainBytes + delta`. Otherwise write `encodeFull` with depth 0.
    6. Count batch-local dependents as you go.
    7. `INSERT … ON CONFLICT DO NOTHING`, setting `byte_length = Buffer.byteLength(text)`.
- **Test:** unit tests of chain grouping, frame ordering and the policy decision, using a fake row set.
- **Negative:** a chain whose root row has a non-null base throws `CorruptContentError`.
- **Stop:** the policy needs a value that is not in `CHAIN_POLICY`.

## T04 | Edit, managed and adoption write paths | PLANNER-READY

- **Depth:** PATCH (transaction).
- **Requires:** T03.
- **May write:** `src/documents/edit.ts`, `src/search/indexed-text.ts`, `src/adoption/require-adoptable-edition.ts`, `src/index.ts`, `test/unit/documents.test.ts`.
- **Read:** `edit.ts` `commitEdit` (L143–270), `planChanges` (L297–371), `insertBodies`/`insertChunks` (L419–480); `require-adoptable-edition.ts`; STOR-INV-1 §7.1 "Search".
- **Algorithm:**
  - **Plan bodies.** Change `plan.bodies` to `{body, baseDigest?}`. A `create` has no base. An `edit` with a new body uses `current.bodySha256` as its base when that differs from the new digest.
  - **Content write.** Step 7 becomes `writeContents`.
  - **`indexed-text.ts`.**
    - Move the `insertChunks` SQL here. It inserts into `collection_search_text` and `collection_search_chunk` with `collection_id`.
    - `ensureIndexed(tx, collectionId, Map<digest, text | undefined>)`: skip present rows; read any missing text with `readTexts`.
    - `pruneIndexed(tx, collectionId, digests)` deletes a text row only when:
      - no open version has that digest, and
      - no version with that digest covers an edition in `collection_indexed_edition` (`from_edition ≤ e.edition` and (`to_edition` is null or `to_edition > e.edition`)).
  - **After step 8** (intervals and opens): `ensureIndexed` the digests of `plan.opens`, using texts from `plan.bodies` (a restore has none). Then `pruneIndexed` the digests of `plan.closes`.
  - **Adoption.** After `requireAdoptableEdition`'s edition check, `INSERT collection_indexed_edition … ON CONFLICT DO NOTHING RETURNING`. When it inserted, `ensureIndexed` the digests of the versions covering that edition. Update the doc comment from "does no object work" to "records the pin for eager indexing".
  - Remove `insertBodies` and `insertChunks`.
- **Test:** the package unit tests.
- **Negative:** none here; the native T07 cases (prune keeps adopted, replay) own it.
- **Stop:** an edit path that writes a body outside `commitEdit`.

## T05 | Reads, history and edition filesystem | PLANNER-READY

- **Depth:** PATCH.
- **Requires:** T04.
- **May write:** `src/editions/read.ts`, `src/search/history.ts`, `src/adapters/mastra-filesystem/edition-filesystem.ts`, and their unit tests.
- **Read:** `read.ts` L160–235, `history.ts` L15–25 and `edition-filesystem.ts` L82–145 (each `documentBody` join); T03 `readTexts`.
- **Algorithm:**
  - Every `utf8Bytes` join becomes `collectionContent.byteLength`, joined on `(collection_id, digest = body_sha256)`.
  - Every `text` read selects the digest and then calls `readTexts` for that single digest. Range and UTF-16 semantics are unchanged.
- **Test:** the package unit tests.
- **Negative:** T07 native reads of a delta version are byte-exact.
- **Stop:** any read that needs bytes from another collection.

## T06 | Ranked search and grep, indexed and on demand | PLANNER-READY

- **Depth:** PATCH.
- **Requires:** T05.
- **May write:** `src/search/search.ts`, `src/adapters/mastra-filesystem/grep.ts`, `test/unit/{search,grep-provider}.test.ts`.
- **Read:** `search.ts` `buildContentStatement` (L234–272), `searchDocuments` (L340–430) and `rankWorkingBodies` (L495–520); `grep.ts` `buildCandidateWhere` (L141), `buildPageQuery` (L193–255) and `grepEdition` (L363); STOR-INV-1 §7.1 "Search".
- **Algorithm:**
  - **`isIndexedEdition(tx, ref)`:** the edition is the head edition, or a row exists in `collection_indexed_edition`.
  - **Indexed ranked search:** the current statement, reading `collection_search_chunk` and `collection_search_text` joined on `(collection_id, digest = body_sha256)`.
  - **On-demand ranked search** (content mode):
    1. Select in-scope versions (interval and mask) in `path COLLATE "C"`, then `document_id`, order, with `byte_length`.
    2. Take a prefix of at most 500 bodies and 64 MiB. Truncation sets `incomplete: true`.
    3. Call `readTexts`, then `rankWorkingBodies`.
    4. Map each result to a `SearchItem`, with `line` from `localizeLine` over the best chunk.
    5. Apply the existing keyset cursor in memory.

    The whole path runs under the same `statement_timeout` savepoint, and a timeout is `incomplete`.
  - **Indexed grep:** narrowing and text come from `collection_search_text`.
  - **On-demand grep:**
    - no narrowing (`narrowing = undefined`);
    - the page query selects `byte_length` from `collection_content` and no text;
    - the page fetcher fills text with `readTexts` for the page's digests;
    - `scanPages`, its bounds and `IncompleteReason` are unchanged.
- **Test:** the unit tests, including on-demand cursor ordering.
- **Negative:** a non-indexed edition never reads `collection_search_*` (asserted on the built SQL).
- **Stop:** changing `GrepEditionResult` or the `incomplete` values.

## T07 | Migration and native qualification | PLANNER-READY

- **Depth:** PATCH, then VERIFY.
- **Requires:** T06, and a merge of the current integration head.
- **May write:**
  - the migration-stream files;
  - `document-collections/test/integration/*.integration.ts`;
  - `test/fixtures/**`.
- **Read:** the WVW-01 T06 recipe (archive TASKS); `0003_document_collections.sql:120–127`; [PROOF](PROOF.md).
- **Algorithm:**
  1. Run `drizzle-kit generate`. In the generated SQL, place the following after the `CREATE TABLE` statements and before the new version FK and the `DROP TABLE` statements:
     - **(a)** Insert into `collection_content` the distinct `(collection_id, body_sha256)` pairs from versions, joined to `document_body`, as `raw` rows: `convert_to(text, 'UTF8')`, depth 0, `chain_bytes` 0, `byte_length = utf8_bytes`.
     - **(b)** Insert into `collection_search_text` the open-version digests, with their text.
     - **(c)** Insert into `collection_search_chunk` the matching `document_search_chunk` rows.
     - `ALTER … payload SET STORAGE EXTERNAL`.
     - `ALTER … text SET COMPRESSION lz4`.
     - `REVOKE UPDATE, DELETE` on `collection_content` and `collection_indexed_edition`.
     - `REVOKE UPDATE` on `collection_search_text` and `collection_search_chunk`, all from `game_runtime`.
  2. Update the baseline, the journal test and the rolling guards.
  3. Port the integration suites to the new relations.
  4. Add the PROOF G02 cases.
- **Test:** PROOF G01 and G02.
- **Stop:**
  - a generated statement order that cannot hold the backfill;
  - a pre-existing migration diff;
  - the migrate role lacks a privilege.

  Record it; do not edit 0000–0004.
