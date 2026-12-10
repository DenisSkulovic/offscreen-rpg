# @offscreen/document-collections

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

Versioned document collections on ordinary PostgreSQL: every story's Library and the ordinary collections stories adopt. This README is the source map, the selected mechanisms and the known gaps; what the package must do is in the requirement set.

## Layout

| Path | Content |
| --- | --- |
| `src/db/tables.ts` | Drizzle tables (`./db` export, for `tools/db-migrations`) |
| `src/operations.ts` | `Actor`, canonical digest, operation receipts, root lock, serialization retry, shared results |
| `src/collections/` | `createCollection`, `setGrantRole`, `revokeGrant`, `retireCollection`, `restoreCollection`; the shared receipted Owner write (`owner-write.ts`) |
| `src/documents/` | Path envelope, batch and single edits (`commitEdit`) |
| `src/content/content.ts` | Content store: `writeContents` (delta or full frame by chain policy), `readTexts` (one recursive chain read, decode and verify) |
| `src/search/` | Indexed-text maintenance, ranked search (indexed, on demand and working text), history, masks |
| `src/search/grep*.ts`, `dialect.ts`, `bounded-match.ts` | Grep: entry and contract (`grep.ts`), PostgreSQL page queries (`grep-pages.ts`), page fetcher with time budget and verified text (`grep-fetch.ts`), page loop (`grep-scan.ts`), regex dialect and narrowing, worker matcher |
| `src/editions/` | Reads at an exact `EditionRef`, including the edition delta (`readEditionChanges`) and pinned version metadata (`readVersionMetadata`) for a consumer's authorized transaction |
| `src/managed/`, `src/adoption/` | Managed prepare and commit; adoption admission and pinning |
| `src/adapters/mastra-filesystem/` | Read-only edition filesystem (`read`, `list`, `stat`); it has no `grep` |
| `src/bodies.ts` | Body validation, hashing and chunking (outside the transaction) |

## Storage and search

**Edits.** Locking the collection root `FOR UPDATE` serializes writers; this is the selected mechanism for the as-if-serial invariant. The authority check (the actor's grant for an ordinary write, the manager scope for a managed one), the receipt lookup and the receipt happen inside that transaction. Managed preparation (`prepareManagedEdition`) validates and encodes outside it, with no database access.

**Bodies.** Bodies live in `collection_content`. Each row is write-once, collection-scoped and keyed by the SHA-256 of the text. A row holds a `raw`, `zstd` or `zstd-delta` frame produced by `@offscreen/text-versioning`. An edited body is stored as a delta against the version it replaced whenever the chain policy accepts it; otherwise it is a full frame. Reads decode the chain and verify every digest. A read may serve text from the search projection only when that text hashes to the body's digest; otherwise it decodes the committed body (DC-67, DC-76).

**Search index.** Search text and chunks (`collection_search_text` and `collection_search_chunk`) exist only for digests of open versions and of editions adopted `eager`. Edits index new digests and prune superseded ones. Adoption pins an edition `eager` when its unindexed text is at most 64 MiB and 500 bodies, and `on-demand` otherwise. Ranking is chunk-local, and a consumer's working text is ranked by the same chunk scoring (`rankWorkingBodies`), which returns each body's score and localized line, so overlay results stay comparable. Both on-demand search and a consumer's working ranking choose their bounded prefix (path order, ≤ 500 bodies, ≤ 64 MiB) from stored byte lengths with `rankingPrefix` before decoding; bodies outside the prefix are never decoded, and a missing or corrupt body fails the search instead of becoming a miss.

**Unindexed editions.** Editions that are not indexed are searched on demand by decoding, within the bounds above.

**Grep.** `grepEdition` is the only grep route. It runs in the caller's authorized REPEATABLE READ transaction, narrows indexed editions with the PostgreSQL regex where that can never be narrower than the JavaScript matcher, reads pages in path (`C`) and document-id order, and matches every body on the caller's shared bounded worker matcher (`boundedMatch`); nothing is matched on the calling thread. Its result names each document by id and logical path and says `incomplete` with a reason when a scan bound stopped it. Mastra's `WorkspaceFilesystem.grep` cannot carry that incomplete result, and Mastra's own grep fallback reads every file and matches on the calling thread without these bounds, so the filesystem view offers no `grep`.

**Consumer reads of exact editions.** A consumer that records exact editions reads their changes and pinned metadata through `readEditionChanges` and `readVersionMetadata` inside its own authorized transaction, never through `./db`. `readVersionMetadata` resolves exact document and version pairs live at the given edition of that collection and returns each keyed by document with the version it resolved, so the caller confirms its own exact pair; a pair that does not resolve is absent, and Story Play treats a recorded base that does not resolve as an integrity failure (a `failed` read, nothing derived in its place).

**Read transactions.** Search, grep and filesystem reads run in one REPEATABLE READ transaction, retried once on a serialization failure. `authorize` may take only `FOR SHARE` or `FOR KEY SHARE` row locks; a named-membership check holds the membership row this way, so a revocation waits for reads already admitted. `editionFilesystem`'s `onRead` reports the document id of each body `readFile` returns, taken from that same read.

**Privileges.** The runtime role cannot UPDATE or DELETE `collection_content`. Collections therefore takes no row lock on content rows: the root lock serializes writers.

## Known limitations and deferred proof

- **Not measured.** Codec load, peak memory and event-loop delay; on-demand latency at its bound; adoption lock hold; dump and restore and logical replication; and calibration against a real agent workload.
- **Decode admission.** Every codec call that decompresses takes one of the codec's process-wide permits ([codec contract](../../foundation/text-versioning/CONTRACT.md#required-behavior)). A chain rebuild calls the codec once per step, so one read can queue several times and be refused partway. `CodecBusyError` then leaves the operation unconverted and rolls back its transaction; callers treat it as transient.
- **Snapshot proof granularity.** The native snapshot-consistency case holds the reader open before its first page, not between pages. The page fetcher is internal.
- **Eager adoption stall.** Eager adoption indexes up to 64 MiB / 500 bodies while holding the source root `FOR UPDATE`. Decoding cost scales with chain depth, not only with bytes. The lock hold time is not measured; the eager threshold may need a decode-cost estimate.
- **Adoption isolation.** `requireAdoptableEdition` refuses any isolation other than READ COMMITTED. Its "not yet indexed" read must see prunes committed before the root lock.
- **On-demand memory.** One on-demand ranked search may hold up to 64 MiB of decoded text, plus its chunk copies, with no cross-request cap. This is the same envelope as `rankWorkingBodies`. Capacity is not measured.
- **Trusted `byte_length`.** The selection and scan budgets trust `byte_length`, which only `writeContents` sets (from the text whose digest is verified), and the runtime role cannot update it. It is not re-checked at decode.
- **Thread pool.** zstd work runs on libuv's pool (default 4 threads), shared with fs and DNS. Decodes that decompress and large encodes take one of 4 permits; small encodes are not counted. `UV_THREADPOOL_SIZE` is not yet sized for production.
- **Migration 0005.** It requires PostgreSQL built with lz4 (`SET COMPRESSION lz4` fails fast otherwise).
- **Cursor across modes.** An on-demand ranked-search cursor carries the same `float4` score text as the indexed path. A cursor is bound to its edition, and the switch of an edition from indexed to on-demand mid-pagination is untested.
- **Unbuilt statements.** The requirement set marks what is not built (`(not built)`): public reading, adoption and discovery, copy with its bound, story forks, and erasure. The owner decided on 2026-12-10 that public reading, copy and fork are built with the product issue that exposes each; the designs are in [DC-CONF-01](../../../work/open/document-collections-conformance/PROPOSAL.md). The `is_public` column exists and nothing sets it, and the catalogue refuses `public`. Erasure still needs its procedure and a scope lock, and must reckon with two facts of the content store: the runtime role cannot update or delete content rows, and a delta-encoded body depends on its base, so erasing a base must not break other versions.
- **Ordinary writes have no product route.** `createCollection`, `setGrantRole`, `revokeGrant`, `retireCollection`, `restoreCollection` and `applyBatch` are called only by tests and the web e2e seed; the API exposes the catalogue and read routes only.
- **Two history implementations.** `listDocumentHistory` (`src/editions/read.ts`, ordinary access) and `documentHistory` (`src/search/history.ts`, consumer-authorized) run the same keyset query; one shared query should serve both. Owner: Collections.
- **Grep page materialization.** A grep page is fetched and, on demand, decoded up to its page byte cap (32 MiB) before the page loop applies the remaining scan-byte budget, so one page may read and decode bodies the budget then excludes. Results and `incomplete` are correct; the cost is the unused part of that page. Owner: Collections, without changing the scan bounds.
- **Remaining foreign reads.** Story Play still joins Collections relations in raw SQL in `publication/writer-references.ts`, `workspace/changes.ts`, `workspace/discard.ts`, `workspace/views.ts`, `writing/attempts/bind.ts` and `writing/context.ts`, and `@offscreen/stories` reads `collection_edition.title` in `configuration/references.ts`. Each needs its own Collections operation, coordinated with its owner.
- **Skipped case.** The 5,000-document performance case runs only with `RET_PERF=1`.
