# @offscreen/document-collections

Collaborative document collections on ordinary PostgreSQL. Private workspace.

## Requirements

This is the package's canonical requirement set. It promotes the accepted statements of [LIB-D01 E2](../../../work/designs/open/library/E2-CONSOLIDATED.md) and [RET-D01 E2](../../../work/designs/open/retrieval/E2-CONSOLIDATED.md) (both owner-ratified 2026-12-05 at bounded scope), [STOR-INV-1](../../../work/designs/open/library/STORAGE-INVESTIGATION.md) (ratified 2026-12-06) and OD-W10-1 (approved 2026-12-06); those dossiers keep the rationale. The cross-package authorization policy (named history, public head, frozen adoption, retirement) is owned by [selected resource authorization](../../../docs/technical/platform/security-and-trust-boundaries.md#selected-resource-authorization-authz-d01-e1) and is applied here, not restated. `(not built)` marks an accepted capability with no source; what is built but unproven is under [known limitations](#known-limitations-and-deferred-proof).

### Purpose

A generic, transport-independent store of versioned document collections: stable identities, exact immutable versions and multi-document editions, named collaboration, and bounded discovery and retrieval at an exact edition. It knows nothing of stories, agents, disclosure, money or HTTP. Consumers: the API [collections module](../../../apps/api/src/modules/collections) (catalogue and preview), `@offscreen/stories` (managed creation, adoption), `@offscreen/story-play` (managed publication, exact reads, search, grep, history, agent mounts), `@offscreen/stories-web` (browser-safe schemas) and `tools/db-migrations` (`./db`).

### Required behavior

**Collections and collaboration**

- An authenticated actor creates an ordinary collection; it is private and the actor is its first owner. Collection, document and version identities are assigned by the server.
- Owners give, change and revoke whole-collection named roles. Owner, Editor and Reader each read every retained edition (policy A); Owners and Editors edit content; only Owners manage membership.
- A trusted consuming owner creates a managed collection inside its own transaction. The collection is bound to an immutable manager scope and has no named members.
- Owners retire an ordinary collection and restore it. Retirement blocks edits, membership changes, new adoption and copy, and keeps all content; Owners can still read it, other members cannot. `(not built: the retire and restore operations; the effects of a retired root on reads, writes, adoption and the catalogue are built)`
- Owners make an ordinary collection publicly readable at its current head only, and withdraw that. Public readers never read history and never edit. `(not built)`
- A reader of an exact edition creates an independent private copy of it: new identities, the copier as sole owner, and no source history, grants or manager state. `(not built)`
- Lawful or security erasure of content is distinct from retirement and leaves an honest gap: every reference reads as erased and nothing is substituted ([STOR-INV-1 §7.1](../../../work/designs/open/library/STORAGE-INVESTIGATION.md#71-shape-and-rules)). `(not built)`

**Documents and editions**

- A document's identity is independent of its path. A new document at a reused path is a new identity; documents never move between collections.
- An ordinary edit is one typed batch of create, update, rename, remove and restore changes. It commits atomically as one new edition, against an optional exact base edition and each changed document's expected current version. A single-document edit conflicts only on that document.
- Remove closes a document's current version without erasing it. Restore reopens retained text as a new version. Neither changes an earlier edition.
- Managed publication: the consumer prepares a candidate against a mandatory exact base edition, with no database access, and then commits it inside its own transaction, so the edition commits or rolls back together with the consumer's state. An empty managed batch is an intentional checkpoint and creates an edition.
- Every write carries an operation id. Repeating it with the same input returns the stored outcome (a committed edition is read back identically); a different input under the same id is `operation-conflict`.
- An ordinary batch whose every change leaves content and metadata unchanged is a `no-op`: its receipt is recorded and no edition is created. An empty ordinary batch is invalid.

**Reads and retrieval**

- Every read names an exact edition: list a collection's documents by path, read a document whole or as a bounded UTF-16 range with a continuation offset, and list a document's versions. There is never a fallback to the latest edition.
- A catalogue lists the collections the actor could adopt now (`mine`, `shared`). Public discovery `(not built)`.
- Ranked lexical search and metadata search over an exact edition, paged. Lexical retrieval is not semantic retrieval; semantic and hybrid retrieval are a future horizon.
- Literal and regular-expression search (grep) over an exact edition, with line and column locators (RET-E2-D1: 1-based line, UTF-16 column), context lines and per-file and total match limits.
- Search and grep support a consumer's working overlay: they exclude named base documents, and consumer-supplied working text is ranked with the same scoring as base results so the two can be merged.
- A read-only filesystem view of an exact edition (list, read, stat) is offered for agent tools. Writes are refused and no host path exists.
- Every result carries provenance: the document id, version id and edition it came from. The filesystem view reports each document whose body it returns.

**Adoption**

- Adoption admission runs inside the consuming owner's transaction. It succeeds only for an active ordinary collection, an actor with a current named role, and an existing exact edition; the consumer persists the pin in the same transaction. From then on, adopted reads are authorized by the consumer, never by the source's members, visibility or lifecycle.

### Invariants

- **Authorization.** An ordinary operation is authorized by the actor's current named role, read inside the operation's own transaction. A missing collection and one the actor is not a member of are indistinguishable (`not-available`). A managed collection refuses every ordinary operation; a managed write is authorized by a trusted manager context that matches the root's immutable scope, never by a grant. An exact read (reads, search, grep, history and the filesystem view at an `EditionRef`) runs a consumer-supplied authorization inside its read transaction before any row is read or counted. A path, id, edition, cursor or mount is never a grant.
- **Revocation and role changes** apply to every operation that starts after they commit; a read already holding the membership row finishes. They never affect a committed adoption or copy.
- **Replay** never repeats an effect. It resolves for the actor who wrote the receipt while that actor is still a member, even after a demotion or retirement, and it answers a former member `not-available`.
- **Serialization.** Every writer of one collection is serialized. A new edition is the head plus one. Committed editions and versions are immutable: a version's interval is closed once and never rewritten.
- **Last owner.** Demotion or revocation never leaves an ordinary collection without an owner, including under concurrency.
- **Content.** A body never changes after it is written, except by lawful erasure. Every read verifies the digest of every body it returns. A missing or corrupt body is a failure, never a substitute.
- **Snapshots.** Search, grep and the filesystem view each read one consistent snapshot of the edition.
- **Incomplete retrieval is explicit.** A search or grep that cannot cover the whole edition within its bounds returns `incomplete` with the deterministic prefix found so far, never a silent miss.
- **Adoption is frozen.** A committed adoption survives every later ordinary source action and is never upgraded to a later edition. Retirement or revocation either precedes the admission check or follows the consumer's commit.
- **No outside effects in a write.** No network or object-storage call happens inside a write transaction.

### Bounds

Resource use is bounded: a request beyond a bound is refused before any effect, or a retrieval ends as explicitly `incomplete`; nothing is silently truncated. Every value below is **selected policy**, adjustable with evidence through its owner; none is a contractual limit.

| Bound | Policy value | Source |
| --- | --- | --- |
| Document body | ≤ 8 MiB UTF-8 | LIB-E2-D1 |
| Ordinary or managed batch | ≤ 256 changes and ≤ 8 MiB of bodies | LIB E1 §3 envelope |
| Path | NFC, ≤ 320 UTF-16 units, ≤ 1,024 UTF-8 bytes, ≤ 16 segments | LIB E1 §3 envelope |
| Range read | ≤ 32 Ki UTF-16 units per window | W6-10b preview |
| Pages (catalogue, documents) | ≤ 100 items | LIB E1 §3 envelope |
| Ranked search | 10 s statement budget; on demand ≤ 64 MiB and ≤ 500 bodies | STOR-INV-1 §7.1, OD-W10-1 |
| Grep | ≤ 64 MiB scanned; 5 s aggregate deadline, applied by the caller (the filesystem view's own default is a 10 s statement timeout); patterns limited to the accepted dialect | STOR-INV-1 §7.1, RET-E2-Q1 |
| Query, pattern and overlay mask | query and pattern ≤ 1,000 characters; ≤ 5,000 masked documents | set at construction (WVW-02); no design record found |
| Eager adoption indexing | an edition with ≤ 64 MiB and ≤ 500 bodies of unindexed text; otherwise `on-demand` | OD-W10-1 |

Chain depth, reconstruction size and decode admission are owned by [Text Versioning](../../foundation/text-versioning/CONTRACT.md#admission).

**Objectives: none accepted.** RET E2 proposes p95 under 500 ms for a 5,000-document search, and WVW-02 proposes ranked p95 ≤ 300 ms and grep p95 ≤ 1 s; neither is binding. **Needs clarification:** the latency, capacity and lock-hold objectives (STOR-Q1) are for the owner to select.

### Best effort

- Ranking quality. Ranking is lexical and chunk-local: a phrase that crosses a chunk boundary may not rank, while grep still finds it. No relevance level is guaranteed, but the order is deterministic.

### Not required

- Text encoding, delta chains and decode admission belong to [`@offscreen/text-versioning`](../../foundation/text-versioning/CONTRACT.md); `Db`, `Tx` and `Executor` to [`@offscreen/db`](../../foundation/db/README.md).
- Story semantics, disclosure classes and spoiler metadata, provisional working files and drafts, agent execution, context assembly and money belong to [Story Play](../../domain/story-play/REQUIREMENTS.md), [Stories](../../domain/stories/REQUIREMENTS.md), Agents and Usage; HTTP and UI belong to the apps and web packages.
- Per-document or per-folder access, group or link grants, staff bypass, nested collections, branching and merging, upstream sync, Git-backed storage, a separate search service and semantic retrieval.
- Search projections are derived aids, never authority.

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

**Edits.** Locking the collection root `FOR UPDATE` serializes writers. The authority check (the actor's grant for an ordinary write, the manager scope for a managed one), the receipt lookup and the receipt happen inside that transaction.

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
- **Not constructed.** Retire and restore operations, public visibility and public discovery (the `is_public` column exists and nothing sets it; the catalogue refuses `public`), `copyCollection` and lawful erasure. A future lawful-erasure Change adds the STOR-INV-1 §7.1 procedure and the scope lock. Who may invoke erasure or a withdrawal reaching adopted uses is unresolved with the player-data lifecycle owner ([Story Play erasure](../../domain/story-play/REQUIREMENTS.md#erasure)).
- **Ordinary writes have no product route.** `createCollection`, `setGrantRole`, `revokeGrant` and `applyBatch` are called only by tests and the web e2e seed; the API exposes the catalogue and read routes only.
- **Agent grep path.** The writer's `grep` tool calls `grepEdition` directly (Story Play drops Mastra's `grep`), so `editionFilesystem`'s `grep` method has no production caller. RET E2 selected Mastra `grep` over the provider.
- **Inherited integration failures.** The integration suite has three failures on main, identical before and after the Story Play reconstruction and DEV-07F batches 2 and 3: two in `search-grep.integration.ts` (RET-Q1) and one in `storage.integration.ts` (STOR-Q3). The records do not name the exact cases; one case is skipped.
