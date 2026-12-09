# @offscreen/document-collections

Collaborative document collections on ordinary PostgreSQL. Private workspace.

## Requirements

> **Wiki: Needs tracing.** This set restates what this README already said, regrouped without a change of meaning. The selected sources are still Design dossiers under `work/`: [LIB E2](../../../work/designs/open/library/E2-CONSOLIDATED.md), [RET E2](../../../work/designs/open/retrieval/E2-CONSOLIDATED.md), [STOR-INV-1 §7](../../../work/designs/open/library/STORAGE-INVESTIGATION.md) and OD-W10-1. Promote their accepted statements here and reconcile their wording at the Library Design's next touch ([where requirements live](../../../REPOSITORY-STRUCTURE.md#where-requirements-live)).

**Purpose.** Store and serve versioned document collections with named access grants. Consumed in source by the API [collections module](../../../apps/api/src/modules/collections), `@offscreen/stories`, `@offscreen/story-play` and, for its browser-safe schemas, `@offscreen/stories-web`; that is not operational acceptance or deployment.

**Required behavior.**

- Create collections, and set and revoke named grants.
- Apply a batch of edits; each batch produces one edition.
- Read documents at an exact edition; ranked search, grep and history over an edition.
- Managed publication (prepare, then commit) and frozen adoption of an edition.
- A read-only filesystem view of an edition, with bounded grep, for agent tools.
- Copy a collection, and lawfully erase its content (STOR-INV-1 §7.1) `(not built)`.

**Invariants.**

- Writes to one collection are serialized, each is authorized by a grant checked at write time, and each leaves an operation receipt.
- A stored body never changes after it is written, and every read verifies the digest of every body it returns.
- Search, grep and filesystem reads of an edition each see one consistent snapshot.
- A search or grep that cannot cover the whole edition within its bounds returns an explicit `incomplete`, never a silent miss.

**Bounds.** One on-demand search of an unindexed edition decodes at most 64 MiB and 500 bodies, within the grep scan bound and the deadlines. Adoption indexes an edition eagerly only within the same limits.

> **Wiki: Needs clarification.** Is the 64 MiB / 500-body limit a requirement or a tunable policy? The eager-adoption note below lets the planner add a decode-cost estimate to it. Owner question, recorded by AEH-D03.

**Not required here.** Text encoding, delta chains and codec admission belong to [`@offscreen/text-versioning`](../../foundation/text-versioning/CONTRACT.md). Database types and transactions (`Db`, `Tx`, `Executor`) belong to [`@offscreen/db`](../../foundation/db/README.md).

## Layout

| Path | Content |
| --- | --- |
| `src/db/tables.ts` | Drizzle tables (`./db` export, for `tools/db-migrations`) |
| `src/operations.ts` | `Actor`, canonical digest, operation receipts, root lock, serialization retry, shared results |
| `src/collections/` | `createCollection`, `setGrantRole`, `revokeGrant` |
| `src/documents/` | Path envelope, batch and single edits (`commitEdit`) |
| `src/content/content.ts` | Content store: `writeContents` (delta or full frame by chain policy), `readTexts` (one recursive chain read, decode and verify) |
| `src/search/` | Indexed-text maintenance, ranked search (indexed and on demand), history, grep dialect, masks |
| `src/editions/` | Reads at an exact `EditionRef` |
| `src/managed/`, `src/adoption/` | Managed prepare and commit; adoption admission and pinning |
| `src/adapters/mastra-filesystem/` | Read-only edition filesystem and bounded grep provider |
| `src/bodies.ts` | Body validation, hashing and chunking (outside the transaction) |

## Storage and search

**Edits.** Every write locks the collection root `FOR UPDATE`, checks a fresh grant and writes an operation receipt.

**Bodies.** Bodies live in `collection_content`. Each row is write-once, collection-scoped and keyed by the SHA-256 of the text. A row holds a `raw`, `zstd` or `zstd-delta` frame produced by `@offscreen/text-versioning`. An edited body is stored as a delta against the version it replaced whenever the chain policy accepts it; otherwise it is a full frame. Reads decode the chain and verify every digest.

**Search index.** Search text and chunks (`collection_search_text` and `collection_search_chunk`) exist only for digests of open versions and of editions adopted `eager`. Edits index new digests and prune superseded ones. Adoption pins an edition `eager` when its unindexed text is at most 64 MiB and 500 bodies, and `on-demand` otherwise (OD-W10-1).

**Historical editions.** Editions that are not indexed are searched on demand by decoding, within the bounds above.

**Read transactions.** Search, grep and filesystem reads run in one REPEATABLE READ transaction, retried once on a serialization failure. `authorize` may take only `FOR SHARE` or `FOR KEY SHARE` row locks. `editionFilesystem`'s `onRead` reports the document id of each body `readFile` returns, taken from that same read.

**Privileges.** The runtime role cannot UPDATE or DELETE `collection_content`. Collections therefore takes no row lock on content rows: the root lock serializes writers.

## Known limitations and deferred proof

- **Acceptance-lead gates, NOT RUN.** STOR-Q1 (codec load, peak memory and event-loop delay; on-demand latency at its bound; adoption lock hold) and STOR-Q4 (dump and restore, logical replication) are owned by the acceptance lead ([PROOF](../../../work/changes/archive/2026-12/other/2026-12-06--wvw-10-text-storage/PROOF.md) G03 and G04). STOR-Q5 (real-agent workload calibration) is retained.
- **Decode admission.** Every codec call that decompresses takes one of the codec's process-wide permits ([codec contract](../../foundation/text-versioning/CONTRACT.md#admission)). A chain rebuild calls the codec once per step, so one read can queue several times and be refused partway. `CodecBusyError` then leaves the operation unconverted and rolls back its transaction; callers treat it as transient.
- **Snapshot proof granularity.** The native snapshot-consistency case holds the reader open before its first page, not between pages. The page fetcher is internal.
- **Eager adoption stall** (review M2). Eager adoption indexes up to 64 MiB / 500 bodies while holding the source root `FOR UPDATE`. Decoding cost scales with chain depth, not only with bytes. The time the lock is held is a recorded G03 measurement; a miss returns to the planner, which may add a decode-cost estimate to the eager threshold.
- **Adoption isolation** (review M3). `requireAdoptableEdition` refuses any isolation other than READ COMMITTED. Its "not yet indexed" read must see prunes committed before the root lock.
- **On-demand memory** (review M4). One on-demand ranked search may hold up to 64 MiB of decoded text, plus its chunk copies, with no cross-request cap. This is the same envelope as `rankWorkingBodies`. Capacity is measured at G03.
- **Trusted `byte_length`** (review L6). The selection and scan budgets trust `byte_length`, which only `writeContents` sets (from the text whose digest is verified), and the runtime role cannot update it. It is not re-checked at decode.
- **Thread pool** (review L7). zstd work runs on libuv's pool (default 4 threads), shared with fs and DNS. Decodes that decompress and large encodes take one of 4 permits; small encodes are not counted. Size `UV_THREADPOOL_SIZE` for production at G03.
- **Migration 0005** (review L8). It requires PostgreSQL built with lz4 (`SET COMPRESSION lz4` fails fast otherwise). Old bodies always had chunk rows, because the retired write path inserted both together.
- **Cursor across modes** (review L9). An on-demand ranked-search cursor carries the same `float4` score text as the indexed path. A cursor is bound to its edition, and the switch of an edition from indexed to on-demand mid-pagination is untested.
- **Copy and erasure.** `copyCollection` and Collections erasure are not constructed. A future lawful-erasure Change adds the STOR-INV-1 §7.1 procedure and the scope lock.
