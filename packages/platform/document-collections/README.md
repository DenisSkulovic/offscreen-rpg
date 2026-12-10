# @offscreen/document-collections

Collaborative document collections on ordinary PostgreSQL. Private workspace.

## Requirements

This is the package's canonical requirement set. It promotes the accepted statements of [LIB-D01 E2](../../../work/archive/2026-12/other/2026-12-10--domain-capabilities/document-collections/E2-CONSOLIDATED.md) and [RET-D01 E2](../../../work/archive/2026-12/other/2026-12-10--domain-capabilities/retrieval/E2-CONSOLIDATED.md) (both owner-ratified 2026-12-05 at bounded scope), [STOR-INV-1](../../../work/archive/2026-12/other/2026-12-10--domain-capabilities/document-collections/STORAGE-INVESTIGATION.md) (ratified 2026-12-06) and OD-W10-1 (approved 2026-12-06); those dossiers keep the rationale. The cross-package authorization policy (named history, public head, frozen adoption, retirement) is owned by [selected resource authorization](../../../docs/technical/platform/security-and-trust-boundaries.md#selected-resource-authorization-authz-d01-e1) and is applied here, not restated. `(not built)` marks an accepted capability with no source; what is built but unproven is under [known limitations](#known-limitations-and-deferred-proof).

### Purpose

A generic, transport-independent store of versioned document collections: stable identities, exact immutable versions and multi-document editions, named collaboration, and bounded discovery and retrieval at an exact edition. It knows nothing of stories, agents, disclosure, money or HTTP. Consumers: the API [collections module](../../../apps/api/src/modules/collections) (catalogue and preview), `@offscreen/stories` (managed creation, adoption), `@offscreen/story-play` (managed publication, exact reads, search, grep, history, agent mounts), `@offscreen/stories-web` (browser-safe schemas) and `tools/db-migrations` (`./db`).

### Required behavior

**Collections and collaboration**

- An authenticated actor creates an ordinary collection; it is private and the actor is its first owner. Collection, document and version identities are assigned by the server.
- Owners give, change and revoke whole-collection named roles. Owner, Editor and Reader each read every retained edition (policy A); Owners and Editors edit content; only Owners manage membership and visibility. These ordinary management operations are required even though no product route calls them yet.
- A trusted consuming owner creates a managed collection inside its own transaction. The collection is bound to an immutable manager scope and has no named members.
- Owners retire an ordinary collection and restore it. Retirement blocks edits, membership and visibility changes, public access, new adoption and copy, and keeps all content; Owners can still inspect it, other members cannot. `(not built: the retire and restore operations; the effects of a retired root on reads, writes, adoption and the catalogue are built)`
- Owners make an active ordinary collection publicly readable and withdraw that. Any reader may then read its current head only; public readers never read history and never edit, and an authenticated public reader may adopt or copy that head (below). `(not built)`
- An authenticated actor who may currently read an exact edition of an active ordinary collection creates an independent private copy of it, subject to applicable reuse policy: a named member may copy any retained edition, a public reader only the current head. The copy has new identities, the copier as sole owner, and no source history, grants or manager state; it commits whole or not at all. `(not built)`
- Lawful or security erasure of content is distinct from retirement and leaves an honest gap: every reference reads as erased and nothing is substituted ([STOR-INV-1 §7.1](../../../work/archive/2026-12/other/2026-12-10--domain-capabilities/document-collections/STORAGE-INVESTIGATION.md#71-shape-and-rules)). A security or legal withdrawal is likewise distinct from ordinary lifecycle. Who may invoke either, and whether a withdrawal reaches adopted uses, is unresolved ([known limitations](#known-limitations-and-deferred-proof)). `(not built)`

**Documents and editions**

- A document's identity is independent of its path. A new document at a reused path is a new identity; documents never move between collections.
- Every live document in an edition has a unique valid path. A path that is not NFC, contains an empty, `.` or `..` segment, a backslash, colon or control character, or a leading or trailing slash, or that collides with another live file or its ancestor (`a` and `a/b`), is refused, never normalized, decoded or truncated.
- Admitted text is well-formed Unicode and is preserved exactly, including a BOM, CRLF line endings and the final newline. Ill-formed text is refused.
- An ordinary edit is one typed batch of create, update, rename, remove and restore changes. It commits as one new edition or not at all: there is no partial publication, implicit merge, silent overwrite or removal inferred from a missing file. Each changed existing document names its expected current version, and a stale version conflicts. Every other batch also names its exact base edition and conflicts when the head has moved (LIB E1 §4): a batch of several changes, a create, a restore and a collection title change. A single update, rename or remove of one existing document may name only its expected version and then conflicts only on that document, so independent single-document edits do not conflict with each other. A fresh batch without a required base is refused as invalid input with no effect; a batch committed before that rule replays from its receipt unchanged.
- Every change to a document's body or metadata (path, title, media type, labels) gives it a fresh version identity. A body changed A→B→A has a new version, so a write still expecting the earlier version fails.
- Remove closes a document's current version without erasing it. Restore is explicit: it reopens retained text as a new version at its old path or an explicit destination and is refused if that path is occupied. Neither changes an earlier edition.
- Managed publication: the consumer prepares a candidate against a mandatory exact base edition and commits it inside its own transaction, so the edition commits or rolls back together with the consumer's state. An empty managed batch is an intentional checkpoint and creates an edition.
- Every write carries an operation id. Repeating it with the same input returns the stored outcome (a committed edition is read back identically); a different input under the same id is `operation-conflict`.
- An ordinary batch whose every change leaves content and metadata unchanged, and whose collection title (if given) equals the current one, is a `no-op`: its receipt is recorded and no edition is created. A title change commits a new edition even when every document change is unchanged, and creates no document version or content row. An empty ordinary batch is invalid.

**Reads and retrieval**

- Every read names an exact edition: list a collection's documents by path, read a document whole or as a bounded UTF-16 range with a continuation offset, and list a document's versions. There is never a fallback to the latest edition.
- A catalogue lists the collections the actor could adopt now (`mine`, `shared`). Public discovery `(not built)`.
- Ranked lexical search and metadata search over an exact edition, paged. Lexical retrieval is not semantic retrieval; semantic and hybrid retrieval are a future horizon.
- Literal and regular-expression search (grep) over an exact edition, with line and column locators (RET-E2-D1: 1-based line, UTF-16 column), context lines and per-file and total match limits.
- Search and grep support a consumer's working overlay: they exclude named base documents, and rank consumer-supplied working text comparably with base results so the two merge into one deterministic order.
- A read-only filesystem view of an exact edition (list, read, stat) is offered for agent tools. Writes are refused and no host path exists.
- Every result carries provenance: the document id, version id and edition it came from. The filesystem view reports each document whose body it returns.

**Adoption**

- Adoption admission runs inside the consuming owner's transaction and requires the consuming owner's authorization, an active ordinary collection, an existing exact edition the actor may currently acquire, and applicable reuse rights. A named member may adopt any retained edition; an authenticated public reader may adopt only the current public head `(not built: current realization admits named members only)`. A stale public selection is refused so the user selects again; it is never silently upgraded to a newer head. The consumer persists the pin in the same transaction.

### Invariants

- **Authorization.** Every operation is admitted in exactly one of these forms, checked inside its own transaction:
  - _Named:_ the actor's current named role on an active ordinary collection.
  - _Public:_ the current head of an active public ordinary collection: reading it, and, for an authenticated reader, adopting or copying it as eligible (above); never history and never source mutation `(not built)`.
  - _Retired-owner inspection:_ an Owner reads a retired ordinary collection. Restoring it is the Owner's separately authorized operation, and receipt replay follows the replay invariant below; no other ordinary operation is admitted while retired.
  - _Managed:_ a trusted manager context that matches the root's immutable scope, never a grant. A managed collection refuses every ordinary operation.
  - _Consumer-authorized exact read:_ how frozen adopted and managed editions are read. Reads, search, grep, history and the filesystem view at an `EditionRef` run a consumer-supplied authorization inside the read transaction before any row is read or counted, never the source's membership, visibility or lifecycle.

  A missing resource and a private one the actor may not access are indistinguishable (`not-available`); a publicly readable resource is not hidden from a reader merely for lacking membership. A path, id, edition, cursor or mount is never a grant.

- **Revocation and role changes** apply to every operation admitted after they commit; an operation already admitted under the earlier role may complete. They never affect a committed adoption or copy.
- **Replay** never repeats an effect. It resolves for the actor who wrote the receipt while that actor is still a member, even after a demotion or retirement, and it answers a former member `not-available`.
- **Concurrent writes behave as if serial.** Editions of one collection are consecutive, no committed change is lost or overwritten, and a write whose expected version or base is stale is refused. Committed editions and versions are immutable: a version's interval is closed once and never rewritten.
- **Last owner.** Demotion or revocation never leaves an ordinary collection without an owner, including under concurrency.
- **Content.** A body never changes after it is written, except by lawful erasure. Every read verifies the digest of every body it returns. A missing or corrupt body is a failure, never a substitute.
- **Derived projections.** Indexed text and search chunks are derived from committed content and are never authority: existence, authorization and returned content come from the authoritative relations.
- **Snapshots.** Search, grep and the filesystem view each read one consistent snapshot of the edition.
- **Incomplete retrieval is explicit.** A search or grep that cannot examine its whole requested scope within its bounds says `incomplete`, never presenting partial coverage as complete. Whatever it does return is authorized, carries correct provenance and follows the deterministic order and continuation the operation promises. Returning the results found so far is permitted, not guaranteed (an indexed search that times out returns none). A page size or match limit the caller requested is ordinary pagination, not incompleteness.
- **Adoption is frozen.** A committed adoption survives every later ordinary source action and is never upgraded to a later edition. Retirement or revocation either precedes the admission check or follows the consumer's commit.
- **Durability and uncertain commit.** A write is reported only after it commits, and a committed edition survives process and database restarts. A caller that cannot tell whether a commit happened repeats the same operation id with the same input and receives either the committed outcome or a first execution, never a second edition. An uncertain managed commit resolves through the consumer's receipt and the matching collection operation, read on the primary (LIB E1 §5).
- **Aggregate resource safety.** Concurrent operations share bounded process resources: decoding takes [Text Versioning admission](../../foundation/text-versioning/CONTRACT.md#admission) and is refused, not over-committed, when busy. Cross-request on-demand memory is not yet capped ([known limitations](#known-limitations-and-deferred-proof)).
- **Database recovery.** A restore or logical replica reconstructs every collection's state and content exactly as of its selected recovery point, with valid content chains; this is not a promise of zero data loss. The backup/restore and recovery gates are owned by [PostgreSQL and database execution](../../../docs/technical/platform/database-infrastructure.md#verification-and-release-gates). Proof: STOR-Q4, NOT RUN.
- **No outside effects in a write.** No network or object-storage call happens inside a write transaction.

### Bounds

**Limits.** Each limit is enforced: a request beyond it is refused before any effect, or a retrieval ends as explicitly `incomplete`; nothing is silently truncated. Each value is selected policy, adjustable with evidence through its owner.

| Limit | Selected policy value | Source |
| --- | --- | --- |
| Document body | ≤ 8 MiB UTF-8 | LIB-E2-D1 |
| Ordinary or managed batch | ≤ 256 changes and ≤ 8 MiB of bodies | LIB E1 §3 envelope |
| Path | NFC, ≤ 320 UTF-16 units, ≤ 1,024 UTF-8 bytes, ≤ 16 segments | LIB E1 §3 envelope |
| Range read | ≤ 32 Ki UTF-16 units per window | W6-10b preview |
| Pages (catalogue, documents) | ≤ 100 items | LIB E1 §3 envelope |
| Ranked search | 10 s statement budget; on demand ≤ 64 MiB and ≤ 500 bodies | STOR-INV-1 §7.1, OD-W10-1 |
| Grep | ≤ 64 MiB scanned; the caller's aggregate deadline (Story Play: 5 s) bounds every page; patterns limited to the accepted dialect | STOR-INV-1 §7.1, RET-E2-Q1 |
| Query, pattern and overlay mask | query and pattern ≤ 1,000 characters; ≤ 5,000 masked documents | **current implementation policy, pending evidence:** set at construction (WVW-02), no design record found |
| Eager adoption indexing | an edition with ≤ 64 MiB and ≤ 500 bodies of unindexed text; otherwise `on-demand` | OD-W10-1 |

Chain depth, reconstruction size and decode admission are owned by [Text Versioning](../../foundation/text-versioning/CONTRACT.md#admission).

**Objectives: none accepted.** No latency or capacity objective is selected. RET E2 proposes p95 under 500 ms for a 5,000-document search, and WVW-02 proposes ranked p95 ≤ 300 ms and grep p95 ≤ 1 s; neither is binding. **Needs clarification:** the latency, capacity and lock-hold objectives (STOR-Q1) are for the owner to select.

### Best effort

- Ranking quality. No relevance level is guaranteed, but the order is deterministic. Ranking is lexical; the current selected mechanism ranks chunk by chunk, so a phrase that crosses a chunk boundary may not rank, while grep still finds it.

### Not required

- Text encoding, delta chains and decode admission belong to [`@offscreen/text-versioning`](../../foundation/text-versioning/CONTRACT.md); `Db`, `Tx` and `Executor` to [`@offscreen/db`](../../foundation/db/README.md).
- Story semantics, disclosure classes and spoiler metadata, provisional working files and drafts, agent execution, context assembly and money belong to [Story Play](../../domain/story-play/REQUIREMENTS.md), [Stories](../../domain/stories/REQUIREMENTS.md), Agents and Usage; HTTP and UI belong to the apps and web packages.
- Per-document or per-folder access, group or link grants, staff bypass, nested collections, branching and merging, upstream sync, Git-backed storage, a separate search service and semantic retrieval.

## Layout

| Path | Content |
| --- | --- |
| `src/db/tables.ts` | Drizzle tables (`./db` export, for `tools/db-migrations`) |
| `src/operations.ts` | `Actor`, canonical digest, operation receipts, root lock, serialization retry, shared results |
| `src/collections/` | `createCollection`, `setGrantRole`, `revokeGrant` |
| `src/documents/` | Path envelope, batch and single edits (`commitEdit`) |
| `src/content/content.ts` | Content store: `writeContents` (delta or full frame by chain policy), `readTexts` (one recursive chain read, decode and verify) |
| `src/search/` | Indexed-text maintenance, ranked search (indexed, on demand and working text), history, masks |
| `src/search/grep*.ts`, `dialect.ts`, `bounded-match.ts` | Grep: entry and contract (`grep.ts`), PostgreSQL pages (`grep-pages.ts`), page loop (`grep-scan.ts`), regex dialect and narrowing, worker matcher |
| `src/editions/` | Reads at an exact `EditionRef`, including the edition delta (`readEditionChanges`) and pinned version metadata (`readVersionMetadata`) for a consumer's authorized transaction |
| `src/managed/`, `src/adoption/` | Managed prepare and commit; adoption admission and pinning |
| `src/adapters/mastra-filesystem/` | Read-only edition filesystem (`read`, `list`, `stat`); it has no `grep` |
| `src/bodies.ts` | Body validation, hashing and chunking (outside the transaction) |

## Storage and search

**Edits.** Locking the collection root `FOR UPDATE` serializes writers; this is the selected mechanism for the as-if-serial invariant. The authority check (the actor's grant for an ordinary write, the manager scope for a managed one), the receipt lookup and the receipt happen inside that transaction. Managed preparation (`prepareManagedEdition`) validates and encodes outside it, with no database access.

**Bodies.** Bodies live in `collection_content`. Each row is write-once, collection-scoped and keyed by the SHA-256 of the text. A row holds a `raw`, `zstd` or `zstd-delta` frame produced by `@offscreen/text-versioning`. An edited body is stored as a delta against the version it replaced whenever the chain policy accepts it; otherwise it is a full frame. Reads decode the chain and verify every digest.

**Search index.** Search text and chunks (`collection_search_text` and `collection_search_chunk`) exist only for digests of open versions and of editions adopted `eager`. Edits index new digests and prune superseded ones. Adoption pins an edition `eager` when its unindexed text is at most 64 MiB and 500 bodies, and `on-demand` otherwise (OD-W10-1). Ranking is chunk-local, and a consumer's working text is ranked by the same chunk scoring (`rankWorkingBodies`), which returns each body's score and localized line, so overlay results stay comparable. Both on-demand search and a consumer's working ranking choose their bounded prefix (path order, ≤ 500 bodies, ≤ 64 MiB) from stored byte lengths with `rankingPrefix` before decoding; bodies outside the prefix are never decoded, and a missing or corrupt body fails the search instead of becoming a miss.

**Historical editions.** Editions that are not indexed are searched on demand by decoding, within the bounds above.

**Grep.** `grepEdition` is the only grep route. It runs in the caller's authorized REPEATABLE READ transaction, narrows indexed editions with the PostgreSQL regex where that can never be narrower than the JavaScript matcher, reads pages in path (`C`) and document-id order, and matches every body on the caller's shared bounded worker matcher (`boundedMatch`); nothing is matched on the calling thread. Its result names each document by id and logical path and says `incomplete` with a reason when a scan bound stopped it. Mastra's `WorkspaceFilesystem.grep` cannot carry that incomplete result, and Mastra's own grep fallback reads every file and matches on the calling thread without these bounds, so the filesystem view offers no `grep` (RET-E2-D1).

**Consumer reads of exact editions.** A consumer that records exact editions reads their changes and pinned metadata through `readEditionChanges` and `readVersionMetadata` inside its own authorized transaction, never through `./db`. `readVersionMetadata` resolves exact document and version pairs live at the given edition of that collection and returns each keyed by document with the version it resolved, so the caller confirms its own exact pair; a pair that does not resolve is absent, and Story Play treats a recorded base that does not resolve as an integrity failure (a `failed` read, nothing derived in its place).

**Read transactions.** Search, grep and filesystem reads run in one REPEATABLE READ transaction, retried once on a serialization failure. `authorize` may take only `FOR SHARE` or `FOR KEY SHARE` row locks; a named-membership check holds the membership row this way, so a revocation waits for reads already admitted. `editionFilesystem`'s `onRead` reports the document id of each body `readFile` returns, taken from that same read.

**Privileges.** The runtime role cannot UPDATE or DELETE `collection_content`. Collections therefore takes no row lock on content rows: the root lock serializes writers.

## Known limitations and deferred proof

- **Acceptance-lead gates, NOT RUN.** STOR-Q1 (codec load, peak memory and event-loop delay; on-demand latency at its bound; adoption lock hold) and STOR-Q4 (dump and restore, logical replication) are owned by the acceptance lead ([PROOF](https://github.com/DenisSkulovic/offscreen-rpg/blob/e6949d8c7f405f6575cc52b822061829731323a0/work/archive/2026-12/other/2026-12-06--wvw-10-text-storage/VERIFICATION.md) G03 and G04). STOR-Q5 (real-agent workload calibration) is retained.
- **Decode admission.** Every codec call that decompresses takes one of the codec's process-wide permits ([codec contract](../../foundation/text-versioning/CONTRACT.md#admission)). A chain rebuild calls the codec once per step, so one read can queue several times and be refused partway. `CodecBusyError` then leaves the operation unconverted and rolls back its transaction; callers treat it as transient.
- **Snapshot proof granularity.** The native snapshot-consistency case holds the reader open before its first page, not between pages. The page fetcher is internal.
- **Eager adoption stall** (review M2). Eager adoption indexes up to 64 MiB / 500 bodies while holding the source root `FOR UPDATE`. Decoding cost scales with chain depth, not only with bytes. The time the lock is held is a recorded G03 measurement; a miss returns to the planner, which may add a decode-cost estimate to the eager threshold.
- **Adoption isolation** (review M3). `requireAdoptableEdition` refuses any isolation other than READ COMMITTED. Its "not yet indexed" read must see prunes committed before the root lock.
- **On-demand memory** (review M4). One on-demand ranked search may hold up to 64 MiB of decoded text, plus its chunk copies, with no cross-request cap. This is the same envelope as `rankWorkingBodies`. Capacity is measured at G03.
- **Trusted `byte_length`** (review L6). The selection and scan budgets trust `byte_length`, which only `writeContents` sets (from the text whose digest is verified), and the runtime role cannot update it. It is not re-checked at decode.
- **Thread pool** (review L7). zstd work runs on libuv's pool (default 4 threads), shared with fs and DNS. Decodes that decompress and large encodes take one of 4 permits; small encodes are not counted. Size `UV_THREADPOOL_SIZE` for production at G03.
- **Migration 0005** (review L8). It requires PostgreSQL built with lz4 (`SET COMPRESSION lz4` fails fast otherwise). Old bodies always had chunk rows, because the retired write path inserted both together.
- **Cursor across modes** (review L9). An on-demand ranked-search cursor carries the same `float4` score text as the indexed path. A cursor is bound to its edition, and the switch of an edition from indexed to on-demand mid-pagination is untested.
- **Not constructed.** Retire and restore operations, public visibility, public reading, public adoption and public discovery (the `is_public` column exists and nothing sets it; the catalogue refuses `public`; every ordinary read and adoption admits named members only), `copyCollection`, lawful erasure and security or legal withdrawal. A future lawful-erasure Change adds the STOR-INV-1 §7.1 procedure and the scope lock. Who may invoke erasure or a withdrawal reaching adopted uses is unresolved with the player-data lifecycle owner ([Story Play erasure](../../domain/story-play/REQUIREMENTS.md#erasure)).
- **Ordinary writes have no product route.** `createCollection`, `setGrantRole`, `revokeGrant` and `applyBatch` are called only by tests and the web e2e seed; the API exposes the catalogue and read routes only.
- **Grep page materialization** (DC-SIMP-01 review M01). A grep page is fetched and, on demand, decoded up to its page byte cap (32 MiB) before the page loop applies the remaining scan-byte budget, so one page may read and decode bodies the budget then excludes. Results and `incomplete` are correct; the cost is the unused part of that page. Owner: a later Collections Change, without changing the scan bounds.
- **Remaining foreign reads.** Story Play still joins Collections relations in raw SQL in `publication/writer-references.ts`, `workspace/changes.ts`, `workspace/discard.ts`, `workspace/views.ts`, `writing/attempts/bind.ts` and `writing/context.ts`, and `@offscreen/stories` reads `collection_edition.title` in `configuration/references.ts`. Each needs its own Collections operation in a later Change coordinated with its owner.
- **Inherited integration failure.** `storage.integration.ts` "STOR-Q3: a flipped base byte fails that version and its dependents; other chains still read" fails on main: `readDocument` of the corrupted version returns `not-available` where the case expects `CorruptContentError`. One performance case (RET-Q1/Q3, 5,000 documents) is skipped.
