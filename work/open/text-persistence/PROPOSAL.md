# Versioned text persistence | design proposal

**State:** Draft (E1, revision 2). **Standing:** [design review 01](reviews/design-review-01.md) of revision 1 (`c46a630dc`) was Changes requested (H1–H4); revision 2 (`20afb5712`) answers every finding ([disposition](#review-01-disposition)), and [design review 02](reviews/design-review-02.md) **approved** it with no blocking finding. Its deferred M1–M4 and L1–L3 go to the plan; M1's two unread call sites were checked by the integrator (`publish-proposal` runs under `publish-step`'s `lockStoryRoot`; `publish-prepared` runs in the transaction that creates the story). Awaiting the owner's baseline decision on D1, D3 and D4. Baseline: `main` a8bd45047 (2026-12-19).

**Kind of change:** a requirements change at component level. No product behavior changes, but contract boundaries move: storing, reading and erasing versioned text moves from Document Collections and Story Play into one owner, and SP-130 is made to hold for late writes.

## Problem

Two packages persist versioned text with the same mechanism, each on its own:

| Mechanism                                                             | Document Collections `src/content/content.ts` (`collection_content`) | Story Play `src/content/{write,read,erase}.ts` (`story_text`) |
| --------------------------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------- |
| Frame row: encoding, payload, digest, byte length, depth, chain bytes | yes                                                                  | yes                                                           |
| Delta base, dependents count, `deltaAllowed`/`acceptDelta` admission  | yes, encoded in transaction                                          | yes, prepared outside, admitted in transaction                |
| Recursive chain read, 33-row bound, root-first decode                 | yes, with ancestor memo                                              | yes, per id                                                   |
| Erasure with tombstones                                               | no (DC-66 not built)                                                 | whole story (SP-130)                                          |
| Logical identity                                                      | `(collection_id, digest)`                                            | `id` (uuid)                                                   |
| Writers serialized by                                                 | collection root `FOR UPDATE` (`lockRoot`)                            | story root (`lockStoryRoot`)                                  |

Both consume the storage-free codec `@offscreen/text-versioning`. About 660 lines of source and their tests do one thing twice, with different identity models and erasure in only one of them.

Two defects show up while comparing them:

- **A late write can land live in an erased story.** `settle.ts` decides whether to keep a model call's output from a `cancelled` flag read before its transaction. Under the story lock it does not learn that the story was erased meanwhile, and `putText` stores the output as a live text; a workspace tool write in flight has the same window. The lock is not the gap. Nothing records that the story's texts are erased, so nothing can refuse or tombstone the late text. SP-130 ("every … model input and output … then reads as erased") and the privacy rule "erasure is not undone" are broken for that text.
- **Story Play's delta base is not scoped relationally.** `story_text_base_id_fkey` is `base_id → id`; only application code keeps a base in the same story.

## Sources read

`packages/foundation/text-versioning/CONTRACT.md` (TV-1–25); `packages/platform/document-collections/REQUIREMENTS.md` (DC-5, DC-66–83, DC-94, DC-97); `packages/domain/story-play/REQUIREMENTS.md` (SP-64, SP-66, SP-130, SP-131, SP-145, SP-160–165); `docs/system/{privacy-and-data-lifecycle,data-integrity,performance-and-capacity,security-boundaries}.md`; `docs/architecture/{building-blocks,information,deployment}.md`; `ROADMAP.md`; `.agents/rules/{architecture-boundaries,stack-data}.md`. Source: both content modules; DC `db/tables.ts`, `operations.ts` (`lockRoot`) and `documents/edit.ts`; SP `db/tables/{text,records,progression}.ts`, `model-call/settle.ts`, `progress/erase-story.ts`; every caller of `readTexts`/`writeContents`/`putText`/`eraseStoryTexts`; migrations 0005 and 0022; the migration registry.

## Requirements that bind the design

- **Exactness and integrity:** TV-17; DC-76 (every returned body digest-verified; missing or corrupt is an integrity error); SP-164 (missing, erased, corrupt and empty are distinct).
- **History compatibility:** DC-94 (reads follow every chain ever permitted, up to 32 deltas); TV-19, TV-24.
- **Immutability:** DC-68, DC-70 (content never changes except by erasure; runtime cannot update content), SP-161, SP-163.
- **Erasure:** DC-66 (per document version, `not built`, no caller), SP-130 (whole story, never revived), SP-131, privacy "erasure is not undone" and "what remains is only identities, digests, states".
- **Erasure authority is unresolved:** DC-66 and SP-130 are exposed to no caller until the data lifecycle decision. This design adds no caller and no erasure operation that a consumer lacks today.
- **Transactions:** data integrity "changes that must agree commit together", "no network call in a transaction", the cross-unit lock order; DC-75, DC-80, DC-82; SP publication atomicity.
- **Bounds:** TV-11–14, TV-20–21; DC-81, DC-84, DC-89, DC-90; "work is bounded by construction".
- **Derived data:** DC-67 (search text is never authority; text is returned only when it hashes to the body's digest).
- **Isolation:** DC-73 (a path, id, edition or cursor grants nothing); "no authority from content".

## The target in one page

```text
Document Collections                 Story Play
 documents, paths, editions,          passages, workspace, model and tool
 membership, search projection,       records, publication, erasure command
 digest reuse policy
        │  body_text_id                      │  text_id
        └──────────────┐        ┌────────────┘
                       ▼        ▼
         @offscreen/text-versioning   (evolved; foundation, see D1)
           codec (unchanged)          frames, digests, chain policy, admission
           store (new, moved)         text_scope, stored_text: write, read, erase scope
```

**One owner.** `@offscreen/text-versioning` owns the frame format **and** its persistence: scoped stored texts, delta relationships, bounded reconstruction, integrity states and whole-scope erasure. Consumers own what a text means, who may read it, which texts they reuse, how they serialize writers, and when erasure may happen.

**Logical identity is a stored text id**, a uuid, never a digest. A digest is a content check, not a key and not a credential. A stored text's text, digest and frame never change; erasure removes the frame.

**Every text belongs to one scope**, the isolation and erasure boundary, named by its consumer: a story id for Story Play, a collection id for Document Collections. The store knows nothing of stories or collections. Every read, write and erasure names the scope, and a delta base is confined to its scope by a foreign key.

## Schema

```text
text_scope
  id          uuid  PK              the consumer's entity id (story id, collection id)
  erased_at   timestamptz null      set by whole-scope erasure; the store never clears it

stored_text
  id          uuid  PK              logical text identity
  scope_id    uuid  not null  FK → text_scope(id) RESTRICT
  digest      text  not null        hex SHA-256 of the text (TV-4)
  byte_length int   not null        0 … MAX_TEXT_BYTES
  encoding    text  not null        raw | zstd | zstd-delta
  base_id     uuid  null      FK (scope_id, base_id) → stored_text(scope_id, id) RESTRICT
  depth       smallint              0 … 32, an upper bound
  chain_bytes int                   ≥ 0, an upper bound
  payload     bytea null            STORAGE EXTERNAL
  erased_at   timestamptz null
  created_at  timestamptz
  unique (scope_id, id)             only as the target of the composite foreign keys
  index  (scope_id, base_id) where base_id is not null      dependents and chains
  index  (scope_id, digest)  where erased_at is null        DC's digest reuse
  check  (payload is null) = (erased_at is not null)
  check  erased_at is not null or (encoding = 'zstd-delta') = (base_id is not null)
  check  base_id is not null or depth = 0
```

- **No polymorphic key.** `text_scope.id` is an opaque id its consumer chooses; it has no foreign key to `story` or `document_collection`. Consumer rows tie it to their entity with a composite foreign key `(consumer scope column, text id) → stored_text(scope_id, id)`, so a passage of story S can only name a text of scope S:
  - DC: `collection_document_version (collection_id, body_text_id)` and `collection_search_text (collection_id, text_id)`.
  - SP: `story_passage (story_id, text_id)`. `story_model_call`, `story_tool_call` and `story_workspace_revision` have no story column; they keep a single-column key to `stored_text(id)`, as they have to `story_text(id)` today. Story Play mints every id it stores, in the same transaction and scope, so no caller supplies one. Erasure's reach for these records rests on that, as it does today; a test proves a text of another scope is never stored for them (review M5).
- **Scope rows are created on first write or first erasure**, so neither consumer changes how it creates stories or collections. The migration backfills the existing ones.
- **Grants, no trigger.** The runtime gets `SELECT, INSERT` and `UPDATE (base_id, payload, erased_at)` on `stored_text` (exactly Story Play's grant on `story_text` today) and `SELECT, INSERT, UPDATE (erased_at)` on `text_scope`; no `DELETE`. Identity, digest, size, encoding, depth and chain bytes are immutable to the runtime by grant. The check `(payload is null) = (erased_at is not null)` keeps a tombstone without a frame. What grants cannot express, that `erased_at` is never cleared, is the store's own rule, as it is Story Play's rule today (D4).

## Operations

**Caller contract.** The caller holds, in its transaction, a lock that serializes every write and erasure of the scope. Both consumers already do: Story Play's `lockStoryRoot` and Document Collections' `lockRoot`, taken before any content write. The store takes no row locks of its own. Every statement below is issued after that lock, so in READ COMMITTED each one sees every write and erasure committed before the lock was granted.

| Operation                                       | Runs                                          | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ----------------------------------------------- | --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `prepareText(text, base?)`                      | outside any transaction                       | Digest, full frame, and a delta when a base text is given (today's Story Play `prepareText`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `putTexts(tx, scopeId, prepared[])`             | caller's transaction, under the caller's lock | `insert into text_scope (id) … on conflict do nothing`, then reads `erased_at` in a new statement. In an erased scope each text is stored already erased: id, digest and size, no frame. Otherwise it reads each base's depth, chain bytes, digest, live state and live dependents, keeps a delta only when the base is live, has the prepared digest and `deltaAllowed`/`acceptDelta` admit it (counting dependents added earlier in the same batch), and stores the full frame otherwise, so a write never fails for physical reasons. Returns the new ids in input order. |
| `liveTextsByDigest(executor, scopeId, digests)` | any executor                                  | The live text id of each digest in the scope, if any. Document Collections' reuse uses it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `readTexts(executor, scopeId, ids)`             | any executor                                  | One recursive statement for all ids, bounded at 33 rows per chain, then a root-first decode with a shared-ancestor memo (64 MiB per call, from DC). Each id is `present` (with its text, possibly empty), `erased`, `missing` or `corrupt`; an id of another scope is `missing`. `CodecBusyError` propagates.                                                                                                                                                                                                                                                                |
| `eraseScope(tx, scopeId)`                       | caller's transaction, under the caller's lock | `insert into text_scope (id, erased_at) values (…, now()) on conflict (id) do update set erased_at = coalesce(text_scope.erased_at, excluded.erased_at)`. This covers a scope with no texts yet. Then, in a new statement, it tombstones every live text of the scope (frame and base removed). It does no codec work.                                                                                                                                                                                                                                                       |

The `./db` subpath exports `textScope` and `storedText` for the migration registry and for consumers' foreign keys.

**Not in the store:** what a text means, authorization, which earlier text a consumer reuses or uses as a delta base, the search projection and its use as a decode shortcut, when erasure may happen, and how writers are serialized.

**Per-text erasure is not built** (review H2). DC-66 has no caller and its authority and semantics are open, so `eraseTexts` is not designed here. When DC-66 is decided, its design must answer:

- Does erasing a version's body reach every identical body in the collection, or one occurrence only?
- How do surviving delta dependents of the erased text stay readable? Rewriting them as full frames is the candidate.
- What happens on `CodecBusyError` during erasure, and what bounds the time spent under the lock?

### Concurrency and lock order

- The store adds no lock and no serialization. Writes and erasure of one scope are serialized by the consumer's existing root lock, so the dependents bound, base liveness and the erased check hold without row locks. Independent stories and collections never wait on each other.
- **The late write is fixed by the erased marker, not by a lock.** `eraseStory` and `settle` already serialize on the story root. After this change the erasure leaves `text_scope.erased_at` set, and the late `putTexts` (after the lock, in a new statement) reads it and stores the text already erased.
- **Lock order:** the [lock order](../../../docs/system/data-integrity.md#invariants) gains one sentence: "The stored-text store takes no locks; its writes run under the owning unit's lock, in that unit's group." Story Play's settlement writes its text after Usage rows (group 6). That order is safe today only because the Usage advisory lock (group 1) serializes every finance transaction; the sentence says so (review M3).

### Erasure and deduplication

- **Logical erasure** tombstones the row: frame and base go; id, digest, size and state stay (permitted by [privacy](../../../docs/system/privacy-and-data-lifecycle.md#erasure)). A tombstone is never revived, and digest reuse never returns it (`liveTextsByDigest` sees only live texts), so a later write of the same text gets a new id.
- **Whole-scope erasure leaves no surviving dependent,** because every text of the scope goes at once and later writes into the scope are stored erased.
- **Deduplication is scope-local, never global.** Document Collections keeps today's reuse: a body whose digest already has a live text in the collection reuses that text id. Story Play does not reuse. Nothing is shared across scopes, so nothing is shared across users. Logical identities are never merged.
- **Derived copies cannot resurrect text.** DC's decode shortcut, search and grep read `collection_search_text` only joined to a live `stored_text` row, so a tombstoned text is never returned from the projection even if its row still exists.
- **Replay and recovery** return committed records whose text reads `erased`; no path reads text from anywhere but `stored_text`.
- **Authority unchanged.** Story Play's `eraseStory` calls `eraseScope` in place of `eraseStoryTexts`. Document Collections calls no erasure, so DC-66 stays `not built` with no caller.

## How each consumer changes

**Document Collections.**

- `src/content/content.ts` (401 lines) is deleted. What stays in DC is genuinely DC's: choosing the predecessor version's text as the delta base; reusing a live text of the same digest (`liveTextsByDigest`); reading verified search text first as a decode shortcut (`indexedTexts`, now joined to live rows).
- `collection_document_version.body_sha256` becomes `body_text_id`; the digest is read from `stored_text`, which owns it. That join is by primary key, one probe per version row, on paths that already join content by `(collection_id, digest)` today, so the access cost does not grow (review M2). Because reuse is kept, search text and chunks stay one per distinct body, as today.
- `collection_search_text` and `collection_search_chunk` are keyed by `text_id` in place of digest.
- Reads map `missing` and `corrupt` to the integrity error (DC-76). `erased` also maps to the integrity error until DC-66 defines its erased read; nothing in DC can erase, so no read sees it.
- DC writes content under `lockRoot`, as today. The runtime gains `UPDATE (base_id, payload, erased_at)` on content, which `collection_content` does not have. DC never issues such an update (D4).
- `collection_content` leaves the `./db` exports (DC-97).

**Story Play.**

- `src/content/{write,read,erase}.ts` (264 lines) and `db/tables/text.ts` (69 lines) are deleted; callers use the store directly. `settle.ts`, `file-commit.ts`, `publish-*`, `reads/passages.ts`, `inspection/steps.ts` and the workspace readers change imports and handle `missing` explicitly (today folded into `corrupt`).
- `story_passage` gets a composite key to its text; the other references move from `story_text` to `stored_text` with the same ids.
- Publication still decodes the sealed workspace texts, and Document Collections encodes them as deltas against the Library's current bodies. Frames cannot be copied across scopes, and copying would give worse chains, so publication does no avoidable decode or re-encode.

## Migration

**Data status (review H4).** No deployment holds data worth preserving outside developer machines. The release definition runs on a local Kind cluster ([deployment](../../../docs/architecture/deployment.md)). Story writing cannot run there yet ([deployment](../../../docs/architecture/deployment.md), "Temporal … not part of it yet"). Public hosting and real customer data need their own authority, which has not been given ([roadmap](../../../ROADMAP.md)). The data that exists is developer data in local Compose and Kind databases. The expand, backfill and contract sequence of `stack-data.md` exists for production-affecting changes and is not needed here (D3).

One forward migration, `0024`, generated by `drizzle-kit`, with a reviewed hand-written data section as migration 0005 has:

1. Create `text_scope` and `stored_text` with the grants.
2. Scopes: every `story_id` of `story_text` and every `collection_id` of `collection_content`.
3. Copy `story_text` → `stored_text` with the **same ids**, payloads, encodings, bases, depths, chain bytes and erased states. Stories whose texts are all erased get `text_scope.erased_at`, since `eraseStoryTexts` erased every text at once.
4. Copy `collection_content` → `stored_text` with a new id per `(collection_id, digest)`, kept in a temporary map; bases are remapped through it. Versions and search rows get their text id through the same map, so a body shared by several versions stays shared exactly.
5. **Assertions in the same transaction**, each aborting the migration on mismatch:
   - Text rows: counts per scope, and for every source row a target with the same digest, byte length, encoding, payload bytes, erased state and base digest.
   - References: every `collection_document_version` row's `body_text_id` resolves in its collection to a text whose digest equals its old `body_sha256`.
   - Derived rows: the `collection_search_text` count per collection is unchanged, and each row's `text_id` has the digest of its old key. The `collection_search_chunk` count per collection is unchanged.
   - Story Play: every passage, model call, tool call and workspace revision still names an existing text of the same id. Its foreign key is validated on retargeting.
6. Retarget Story Play's foreign keys, drop `body_sha256` and the digest keys, then drop `story_text` and `collection_content`.

**Proof by reconstruction:** a real-PostgreSQL migration test builds the 0023 schema and seeds both old tables with codec-produced raw, zstd and delta chains. The seed includes a 32-deep chain, DC bodies shared by several versions and searchable texts with chunks, an erased Story Play story and an empty text. The test migrates, then checks that every id reads back to the exact original text and digest through the new store, and that every reference-level assertion above holds. A second case seeds a mismatch and checks that the migration aborts and leaves the old tables in place. A read-only reconciliation command decodes and digest-checks every stored text of a database. It is run here only on disposable test databases. Applying the migration to any developer database is the owner's own step; applying it to a shared database is not authorized and not planned.

## Requirements changes (written before construction)

- **Text Versioning contract:** gains the store's requirements: scoped identity, the four read states, the caller-serialization contract, write admission and fallback, writes into an erased scope, whole-scope erasure and no revival, the 33-row read bound (moved from DC-94), and the exports. TV-18 narrows to the codec. "Not required: storing frames" and the storage exclusions are removed. TV-16 stays: the package remains ESM without top-level `await`, and its new dependencies (`drizzle-orm`, `@offscreen/db`) are already loaded by both CommonJS consumers.
- **Document Collections:** DC-67, DC-68, DC-70, DC-76, DC-94 and DC-97 are restated against the store. DC-66 stays `not built` and gains the three questions above.
- **Story Play:** SP-130 names `eraseScope` and covers texts written after the erasure. SP-164 maps the store's states.
- **System:** the lock-order sentence above. `information.md` and `building-blocks.md` show the new owner of stored text.

## Alternatives considered

- **Keep two implementations.** Rejected: one mechanism duplicated, with erasure in only one copy.
- **Store all text in Document Collections** (one-document collections for Story Play). Rejected by the brief and on merit: it would give Story Play's private workspace collection semantics, membership and search it must not have.
- **A content-addressed store keyed by `(scope, digest)`.** The smallest change for DC, but the digest becomes the identity, Story Play's identities merge, and erasing one occurrence erases every occurrence. Rejected.
- **A separate physical-payload table with reference counts.** Rejected as unneeded machinery: scope-local reuse plus deltas covers duplicates.
- **Store-owned row locks and per-text erasure with materialization** (revision 1). Rejected after review 01. No consumer in this increment needs them; both consumers already serialize writers, and per-text erasure has no caller.
- **A new foundation package** beside the codec, instead of evolving it (D1).

## Repository footprint (proposed, estimated)

Basis: the line counts of the deleted files are measured (`wc -l` at a8bd45047). The new and adapted lines are estimated from the operations above, where `readTexts` and the admission logic move nearly as they are. The count of DC re-keying sites comes from a grep of `bodySha256`, `body_sha256`, `collection_search_text` and `collection_content` in DC `src/`: 81 references in 9 files, outside the two deleted or rewritten files.

| Unit                                     | Change                                                                                                                                                   | Estimate                                                                            |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `packages/foundation/text-versioning`    | new `src/store/` (tables, put, read, erase scope, digest lookup), `./db` export, CONTRACT, README; unit and real-PostgreSQL tests                        | +260 source, +450 tests, +60 docs                                                   |
| `packages/platform/document-collections` | delete `content/content.ts` (−401); re-key versions and search in edit, reads, list-by-path, filesystem, adoption, search, grep (81 references, 9 files) | −401, +~170 source; content unit tests move to the store                            |
| `packages/domain/story-play`             | delete `content/*` (−264) and `db/tables/text.ts` (−69); about 10 callers retargeted                                                                     | −333, +~50 source; content integration tests move to the store; new late-write test |
| `packages/foundation/db/migrations`      | `0024` SQL and snapshot                                                                                                                                  | generated, plus ~150 hand-written SQL                                               |
| `tools/db-migrations`                    | registry, schema baseline fixture, migration reconstruction test                                                                                         | +~250 tests; fixture regenerated                                                    |
| `apps/api`                               | none (already maps `CodecBusyError`)                                                                                                                     | 0                                                                                   |
| docs                                     | lock order, information view, building blocks                                                                                                            | small edits                                                                         |

Net hand-written source: about −250 lines (−734 deleted, about +480 added), with one implementation in place of two and erasure that holds for late writes. These are estimates; the plan replaces them with a file map.

## Delivery

Concurrent work: `change/ent-retire-daily-steps` and `design/usg-metering` touch none of these files, and Story Play renewal is already on `main`. The only shared files are the migration stream and its snapshot, so this initiative takes the next migration number at merge time and regenerates if another migration lands first.

Planned issues after baseline (sizes indicative):

- TP-01: store requirements and failing specification tests.
- TP-02: store implementation.
- TP-03: Story Play cutover.
- TP-04: Document Collections cutover.
- TP-05: migration 0024 with the reconstruction test.
- TP-06: requirements and documentation reconciliation.

TP-03, TP-04 and TP-05 are one schema change: separate issues for review, one merge.

## Verification design

Everything below runs on real PostgreSQL except the codec; the codec and consumer specification suites stay as they are.

- **One mechanism:** both consumers import the store, and no table other than `stored_text` holds frames (schema check).
- **Standalone scope:** a scope with no collection or story row.
- **Round trips:** raw, zstd and delta texts, the empty text and a 32-deep historical chain round-trip exactly; a 34-row chain is refused as corrupt.
- **Admission:** sequential writes against one base never exceed 16 live dependents, including within one batch, and a base of the wrong digest, or an erased base, falls back to a full frame.
- **Cross-scope:** a base in another scope is refused by the foreign key; a read naming another scope's id returns `missing`; Story Play never records a text of another scope for model calls, tool calls or workspace revisions (M5).
- **States:** missing, corrupt (bad digest, broken chain), empty and erased are distinct.
- **Erasure:**
  - Erasing a scope tombstones every text.
  - Erasing an empty scope, then writing, stores the write erased.
  - A write after erasure is stored erased.
  - Rewriting an erased text gets a new id; the old one stays erased and digest reuse does not return it.
  - **Story Play:** a settlement whose cancellation flag predates an erasure stores its output erased (the late-write test, failing today).
- **Derived data:** search and grep never return the text of an erased body, even when its projection row exists (store-level erasure in a test fixture).
- **Rollback:** a publication transaction that fails after writing texts leaves no texts and no references.
- **Retained suites:** DC edition, search and grep; Story Play recovery, settlement and publication.
- **Migration:** the reconstruction and abort cases above, the structure gate and the migration review suite.

## Decisions for the owner

- **D1 Placement.**
  - _Recommended:_ evolve `@offscreen/text-versioning` to own the store as well as the codec. That is one cohesive package for one frame format and its persistence, which is the architecture law's default ("start as one cohesive package; split only for a concrete reason"). The 33-row read bound stays beside the chain policy it must match.
  - _Cost:_ TV-18 ("no I/O") narrows to the codec, and the package gains a database dependency.
  - _Alternative:_ a new foundation package (`@offscreen/text-store`) beside a storage-free codec. It keeps TV-18 whole, at the cost of one more package and a policy split.
  - The reviewer leans toward the alternative (M1, non-blocking).
- **D3 Cutover.**
  - _Recommended:_ one migration that copies, asserts and drops the old tables, with no coexistence period. Only developer data exists (evidence above); the in-migration assertions abort on any mismatch, and the reconstruction test proves the text.
  - _Alternative:_ expand and contract. The new tables are written and read while the old ones stay read-only for one release, then a later migration drops them. That means two migrations and a release of dual schema, for data that does not need protecting.
- **D4 Runtime update on Collections content.**
  - _Recommended:_ accept that the runtime role holds `UPDATE (base_id, payload, erased_at)` on all stored text, Collections' included. This is Story Play's existing grant on `story_text`, and the shared table cannot grant per consumer. DC-70 becomes "the runtime changes content only to erase it, and never revives it". DC issues no update.
  - _Alternative:_ keep DC-70's grant-level wording by splitting stored text into two physical tables, which reintroduces two copies of the schema. A trigger restricting updates was considered and rejected: a new mechanism class this schema does not use, for a rule grants and one check already nearly express.

D2 of revision 1 is withdrawn. Document Collections keeps today's digest reuse within a collection, so its behavior is unchanged, and erasure reach is left to the DC-66 design. Not asked: who may invoke erasure (unchanged, open), retention periods, any user-facing deletion.

## Risks

- **Migration of developer databases.** The migration rewrites both content tables. Mitigation: in-migration assertions at row and reference level abort on any mismatch; the reconstruction and abort tests; and a read-only reconciliation command for the owner's own databases.
- **DC re-keying churn** (81 references) across search and grep is the largest change by lines and the likeliest place for a regression. Mitigation: the existing DC search, grep and exact-read suites stay unchanged as the judge.
- **Caller contract violation.** A future consumer that writes without serializing its scope could exceed the dependents bound or write live text after erasure. The contract is a stated requirement of the store, the store's tests cover both consumers' paths, and a new consumer is reviewed against it.

## Review 01 disposition

| Finding                               | Disposition                                                                                                                                                                                                                                 |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| H1 store row locks, D4 premise        | Accepted. Row locks, extra grant columns and the trigger are removed; the caller-serialization contract is stated; D4 is restated with its real necessity and alternative; the late-write claim is corrected (Operations; Concurrency; D4). |
| H2 per-text erasure without a caller  | Accepted. `eraseTexts` and materialization are not designed; DC-66 stays `not built` with its three questions; D2 is withdrawn (Operations; D2 note).                                                                                       |
| H3 scope lifecycle                    | Accepted. `putTexts` and `eraseScope` specify the scope upsert, the fresh statement after the caller's lock, and the empty-scope case; tests added (Operations; Verification). With H1 there is no scope lock.                              |
| H4 data premise, reference assertions | Accepted. The data status is evidenced; reference-level and derived-row assertions and an abort case are added (Migration).                                                                                                                 |
| M1 placement                          | Kept as owner decision D1, with the reviewer's lean recorded.                                                                                                                                                                               |
| M2 join and duplication cost          | Answered: primary-key join replacing an existing join; reuse kept, so no projection growth (DC changes).                                                                                                                                    |
| M3 lock-order sentence                | Added (Concurrency).                                                                                                                                                                                                                        |
| M4 starvation                         | Moot: no shared scope lock.                                                                                                                                                                                                                 |
| M5 single-column references           | Test added (Schema; Verification).                                                                                                                                                                                                          |
| L1 depth after materialization        | Moot: no materialization.                                                                                                                                                                                                                   |
| L2 footprint basis                    | Basis and re-keying count added (Footprint).                                                                                                                                                                                                |
| L3 unique beside primary key          | Annotated (Schema).                                                                                                                                                                                                                         |
