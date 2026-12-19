# Versioned text persistence | design proposal

**State:** Draft (E1). **Standing:** awaiting independent design review, then the owner's baseline decision. Baseline: `main` a8bd45047 (2026-12-19). Reviews go in `reviews/`.

**Kind of change:** a requirements change at component level. No product behavior changes, but contract boundaries move: storing, reading and erasing versioned text moves from Document Collections and Story Play into one owner, and several guarantees are restated there (and one is strengthened).

## Problem

Two packages persist versioned text with the same mechanism, each on its own:

| Mechanism                                                             | Document Collections `src/content/content.ts` (`collection_content`) | Story Play `src/content/{write,read,erase}.ts` (`story_text`) |
| --------------------------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------- |
| Frame row: encoding, payload, digest, byte length, depth, chain bytes | yes                                                                  | yes                                                           |
| Delta base, dependents count, `deltaAllowed`/`acceptDelta` admission  | yes, in transaction                                                  | yes, prepared outside, admitted in transaction                |
| Recursive chain read, 33-row bound, root-first decode                 | yes, with ancestor memo                                              | yes, per id                                                   |
| Erasure with tombstones                                               | no (DC-66 not built)                                                 | whole story (SP-130)                                          |
| Logical identity                                                      | `(collection_id, digest)`                                            | `id` (uuid)                                                   |
| Concurrency                                                           | collection root `FOR UPDATE`, no row locks                           | story lock and base row `FOR NO KEY UPDATE`                   |

Both consume the storage-free codec `@offscreen/text-versioning`. About 660 lines of source and their tests do one thing twice, with different identity models, different lock disciplines and erasure in only one of them.

Two defects show up while comparing them:

- **A late write can land live in an erased story.** `settle.ts` decides whether to keep the output from a `cancelled` flag read before its transaction and does not recheck it under the story lock. If the erasure commits in between, `putText` stores the output as a live text in the erased story; a workspace tool write in flight has the same window. SP-130 ("every … model input and output … then reads as erased") and the privacy rule "erasure is not undone" are broken for that text.
- **Story Play's delta base is not scoped relationally.** `story_text_base_id_fkey` is `base_id → id`; only application code keeps a base in the same story.

## Sources read

`packages/foundation/text-versioning/CONTRACT.md` (TV-1–25); `packages/platform/document-collections/REQUIREMENTS.md` (DC-5, DC-66–83, DC-94, DC-97); `packages/domain/story-play/REQUIREMENTS.md` (SP-64, SP-66, SP-130, SP-131, SP-145, SP-160–165); `docs/system/privacy-and-data-lifecycle.md`, `data-integrity.md` (lock order), `performance-and-capacity.md`, `security-boundaries.md`; `docs/architecture/building-blocks.md`, `information.md`; `.agents/rules/architecture-boundaries.md`, `stack-data.md`. Source: both content modules, `db/tables.ts` of DC, `db/tables/{text,records,progression}.ts` of SP, every caller of `readTexts`/`writeContents`/`putText`/`eraseStoryTexts`, migrations 0005 and 0022, the migration registry.

## Requirements that bind the design

- **Exactness and integrity:** TV-17; DC-76 (every returned body digest-verified, missing or corrupt is an integrity error); SP-164 (missing, erased, corrupt and empty are distinct).
- **History compatibility:** DC-94 (reads follow every chain ever permitted, up to 32 deltas); TV-19, TV-24.
- **Immutability:** DC-68, DC-70 (content never changes except by erasure; runtime cannot update content), SP-161, SP-163.
- **Erasure:** DC-66 (per document version, `not built`, no caller), SP-130 (whole story, never revived), SP-131, privacy "erasure is not undone", "what remains is only identities, digests, states".
- **Erasure authority is unresolved:** DC-66 and SP-130 are exposed to no caller until the data lifecycle decision. This design adds no caller.
- **Transactions:** data integrity "changes that must agree commit together", "no network call in a transaction", the cross-unit lock order; DC-75, DC-80, DC-82; SP publication atomicity.
- **Bounds:** TV-11–14, TV-20–21; DC-81, DC-84, DC-89, DC-90; "work is bounded by construction".
- **Derived data:** DC-67 (search text never authority; text returned only when it hashes to the body's digest).
- **Isolation:** DC-73 (a path, id, edition or cursor grants nothing); "no authority from content".

## The target in one page

```text
Document Collections                 Story Play
 documents, paths, editions,          passages, workspace, model and tool
 membership, search projection        records, publication, erasure command
        │  body_text_id                      │  text_id
        └──────────────┐        ┌────────────┘
                       ▼        ▼
         @offscreen/text-versioning   (evolved; foundation)
           codec (unchanged)          frames, digests, chain policy, admission
           store (new, moved)         text_scope, stored_text: write, read, erase
```

**One owner.** `@offscreen/text-versioning` owns the frame format **and** its persistence: scoped stored texts, delta relationships, bounded reconstruction, integrity states and the erasure mechanism. Consumers own what a text means, who may read it and when it may be erased.

**Logical identity is a stored text id**, a uuid, never a digest. A digest is a content check, not a key and not a credential. Physical encoding (raw, zstd, delta) can change under a fixed id only by erasure's materialization (below); the text and digest of an id never change.

**Every text belongs to one scope**, the isolation and erasure boundary, named by its consumer: a story id for Story Play, a collection id for Document Collections. The store knows nothing of stories or collections. Every read, write and erasure names the scope; a delta base is relationally confined to its scope.

## Schema

```text
text_scope
  id          uuid  PK              the consumer's entity id (story id, collection id)
  erased_at   timestamptz null      set once by whole-scope erasure; never cleared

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
  unique (scope_id, id)                                composite FK target
  index  (scope_id, base_id) where base_id is not null dependents and chains
  check  (payload is null) = (erased_at is not null)
  check  erased_at is not null or (encoding = 'zstd-delta') = (base_id is not null)
  check  base_id is not null or depth = 0
```

- **No polymorphic key.** `text_scope.id` is an opaque id its consumer chooses; it has no foreign key to `story` or `document_collection`. Consumer rows tie it to their entity by a composite foreign key `(consumer scope column, text id) → stored_text(scope_id, id)`, so a passage of story S can only name a text of scope S:
  - DC: `collection_document_version (collection_id, body_text_id)` and `collection_search_text (collection_id, text_id)`.
  - SP: `story_passage (story_id, text_id)`. `story_model_call`, `story_tool_call` and `story_workspace_revision` carry no story column; they keep a single-column key to `stored_text(id)`, and isolation for them is the store's scoped read (an id outside the scope reads as `missing`). Adding a story column to three tables to make this relational buys nothing a caller can exploit: Story Play mints every id it stores.
- **Scope rows are created on first write** (`insert … on conflict do nothing`), so neither consumer changes how it creates stories or collections, and the migration backfills the existing ones.
- **Erasure cannot be undone by the database either.** A small `BEFORE UPDATE` guard trigger refuses any update of an erased row and any update of a live row other than materialization to a root frame, and refuses clearing `text_scope.erased_at`. Column grants keep `id`, `scope_id`, `digest` and `byte_length` immutable; the runtime has no `DELETE`. This replaces DC-70's grant-only "runtime cannot update content" with an enforced, narrower statement: the runtime changes content only by erasure.

## Operations

| Operation                           | Runs                    | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ----------------------------------- | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `prepareText(text, base?)`          | outside any transaction | Digest, full frame, and a delta when a base text is given (today's Story Play `prepareText`).                                                                                                                                                                                                                                                                                                                                                                                     |
| `putTexts(tx, scopeId, prepared[])` | caller's transaction    | Ensures the scope, locks it `FOR KEY SHARE`, locks the named bases `FOR NO KEY UPDATE` in id order, then counts live dependents in a **separate statement** (it sees dependents committed while it waited). Keeps a delta only when the base is live, has the prepared digest, and `deltaAllowed`/`acceptDelta` admit it; otherwise stores the full frame, so a write never fails for physical reasons. In an erased scope it stores the row already erased. Returns the new ids. |
| `readTexts(executor, scopeId, ids)` | any executor            | One recursive statement for all ids, bounded at 33 rows per chain; root-first decode with a shared-ancestor memo (64 MiB per call, from DC). Each id is `present` (with text, possibly empty), `erased`, `missing` or `corrupt`. `CodecBusyError` propagates.                                                                                                                                                                                                                     |
| `eraseTexts(tx, scopeId, ids)`      | caller's transaction    | Locks the scope `FOR UPDATE`, materializes each surviving live dependent of an erased text as a root full frame (decoded and re-encoded one at a time), then tombstones the texts.                                                                                                                                                                                                                                                                                                |
| `eraseScope(tx, scopeId)`           | caller's transaction    | Locks the scope `FOR UPDATE`, marks it erased and tombstones every text in it.                                                                                                                                                                                                                                                                                                                                                                                                    |

The `./db` subpath exports `textScope` and `storedText` for the migration registry and for consumers' foreign keys.

**Not in the store:** what a text means, authorization, digest-keyed reuse policy, the search projection and its use as a decode shortcut, when erasure may happen. Those stay with the consumers.

### Concurrency and lock order

- Writers share the scope lock (`FOR KEY SHARE`), so independent writes in one scope do not serialize on it; erasure takes it exclusively (`FOR UPDATE`), so a write either commits before the erasure or sees the scope erased. That closes the late-write defect by construction instead of by each caller's care.
- Concurrent writers on the **same base** serialize on that base row, which makes the 16-dependents bound hold under concurrency (today DC relies on its collection lock and SP on its story lock for this).
- No new global serialization: locks are per scope and per base row. Independent stories and collections never wait on each other.
- **Lock order:** the store's locks belong to the lock group of the consumer that calls it, taken after the consumer's own domain locks: scope row, then base rows by id. Story Play's texts fall in group 4, Document Collections' managed Library texts in group 5. The [lock order](../../../docs/system/data-integrity.md#invariants) gains this sentence.
- `FOR KEY SHARE`, `FOR NO KEY UPDATE` and `FOR UPDATE` need `UPDATE` privilege; the runtime role gets `UPDATE (erased_at)` on `text_scope` and `UPDATE (encoding, base_id, depth, chain_bytes, payload, erased_at)` on `stored_text`, within the guard trigger's rules.

### Erasure, dependents and deduplication

- **Logical erasure** tombstones the row: payload and base go, id, digest, size and state stay (permitted by [privacy](../../../docs/system/privacy-and-data-lifecycle.md#erasure)). A tombstone is never revived (trigger) and is never reused: a later write of the same text gets a new id.
- **A surviving dependent is never left unreconstructable.** Before a base is erased, each live dependent outside the erased set is decoded and rewritten as a full root frame. Its own dependents keep their recorded depth and chain bytes, which become generous upper bounds; nothing reads them as exact. Bound: at most 16 direct dependents per erased text, one 8 MiB text decoded at a time.
- **Deduplication** is physical and scope-local, never global: identical text in one scope can be stored as a tiny delta against an earlier identical text. Logical identities are never merged. Nothing deduplicates across scopes, so nothing crosses users.
- **Derived copies cannot resurrect text.** DC's decode shortcut and its search and grep read the projection only joined to a live `stored_text` row, so a tombstoned text is never returned from `collection_search_text` even if its row still exists.
- **Replay and recovery** return committed records whose text reads `erased`; no path re-reads bytes from anywhere but `stored_text`.
- **Authority unchanged.** Story Play's `eraseStory` calls `eraseScope`; Document Collections calls neither erase operation, so DC-66 stays `not built` with no caller.

## How each consumer changes

**Document Collections.**

- `src/content/content.ts` (401 lines) is deleted. What stays in DC is genuinely DC's: choosing the predecessor version's text as the delta base, and reading verified search text first as a shortcut (`indexedTexts`, now joined to live rows).
- `collection_document_version.body_sha256` becomes `body_text_id`; the digest is read from `stored_text` (one owner of the fact). `collection_search_text` and `collection_search_chunk` are keyed by `text_id` instead of digest.
- An unchanged body keeps its predecessor's text id, as today. A changed body gets a new text. DC no longer looks up an existing text by digest across documents (see D2).
- Reads map `missing`/`corrupt` to the integrity error (DC-76) and `erased` to an integrity error until DC-66 is built.
- `collection_content` is removed from the `./db` exports (DC-97).

**Story Play.**

- `src/content/{write,read,erase}.ts` (264 lines) and `db/tables/text.ts` are deleted; callers use the store directly. `settle.ts`, `file-commit.ts`, `publish-*`, `reads/passages.ts`, `inspection/steps.ts` and the workspace readers change their imports and the `missing` state.
- `story_passage` gets a composite key to its text; the other references are retargeted from `story_text` to `stored_text` with the same ids.
- Publication still decodes the sealed workspace texts and Document Collections encodes them as deltas against the Library's current bodies. Copying frames across scopes is not possible (different scopes) and would give worse chains; there is no avoidable decode or re-encode.

## Migration

One forward migration, `0024`, generated by `drizzle-kit` with a reviewed hand-written data section, as migration 0005 did:

1. Create `text_scope`, `stored_text`, the trigger and the grants.
2. Scopes: every `story_id` of `story_text` and every `collection_id` of `collection_content`.
3. `story_text` → `stored_text` with the **same ids**, payloads, encodings, bases, depths, chain bytes and erased states.
4. `collection_content` → `stored_text` with a new id per `(collection_id, digest)`, recorded in a temporary map; bases remapped through it. Versions and search rows get their text id through the same map. Existing sharing of one body by several versions is kept exactly.
5. Assertions in the same transaction, aborting the migration on any mismatch: row counts per scope, and for every source row a target with the same digest, byte length, encoding, payload bytes, erased state and base digest.
6. Retarget Story Play's foreign keys, then drop `story_text` and `collection_content` (see D3).

**Proof by reconstruction:** a real-PostgreSQL migration test builds the 0023 schema, seeds both old tables with codec-produced raw, zstd and delta chains (including a 32-deep chain, shared DC bodies, erased SP rows and an empty text), migrates, and checks that every id reads back to the exact original text and digest through the new store. A read-only reconciliation command decodes and digest-checks every stored text of a database; it is run here only on disposable test databases. Applying the migration to any shared database is not authorized and not planned.

## Requirements changes (written before construction)

- **Text Versioning contract:** gains the store's requirements: scoped identity, the four integrity states, write admission and fallback, concurrency bounds, erasure and materialization, no revival, the 33-row read bound (moved from DC-94), the exports. TV-18 narrows to the codec; "Not required: storing frames" and the storage exclusions are removed.
- **Document Collections:** DC-67, DC-68, DC-70, DC-76, DC-94 and DC-97 are restated against the store; DC-66 stays `not built` and names the store's `eraseTexts` as its mechanism.
- **Story Play:** SP-130 names the store's `eraseScope` and covers late writes; SP-164 maps the store's states.
- **System:** the lock-order sentence above; `information.md` and `building-blocks.md` show the new owner of stored text.

## Alternatives considered

- **Keep two implementations.** Rejected: duplicated mechanism with divergent locking, one without erasure.
- **Store all text in Document Collections** (one-document collections for Story Play). Rejected by the brief and on merit: it gives Story Play's private workspace collection semantics, membership and search it must not have.
- **Content-addressed store keyed by `(scope, digest)`.** Smallest change for DC, but it makes the digest the identity, merges Story Play's identities, and makes erasure of one occurrence erase every occurrence. Rejected.
- **A separate physical-payload table with reference counts** (logical text → shared payload). Gives exact byte sharing, but adds a second table, refcount maintenance under locks and a harder erasure. Delta-against-identical-text achieves near-zero cost for duplicates with the existing codec. Rejected as unneeded machinery.
- **A new foundation package** beside the codec instead of evolving it (D1).

## Repository footprint (proposed, estimated)

| Unit                                     | Change                                                                                                                               | Estimate                                                                  |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| `packages/foundation/text-versioning`    | new `src/store/` (write, read, erase, tables), `./db` export, CONTRACT, README, unit + real-PostgreSQL tests                         | +350 source, +600 tests, +80 docs                                         |
| `packages/platform/document-collections` | delete `content/content.ts`; re-key versions and search to text ids in edit, reads, list-by-path, filesystem, adoption, search, grep | −401 / +~180 source; tests adjusted, content unit tests move to the store |
| `packages/domain/story-play`             | delete `content/*` and `db/tables/text.ts`; ~10 callers retargeted                                                                   | −330 / +~60 source; content integration tests move to the store           |
| `packages/foundation/db/migrations`      | `0024` SQL + snapshot                                                                                                                | generated, plus ~120 hand-written SQL                                     |
| `tools/db-migrations`                    | registry, schema baseline fixture, migration reconstruction test                                                                     | +~250 tests, fixture regenerated                                          |
| `apps/api`                               | none (already maps `CodecBusyError`)                                                                                                 | 0                                                                         |
| docs                                     | lock order, information view, building blocks                                                                                        | small edits                                                               |

Net source: roughly −150 lines, with one implementation instead of two and erasure added for both consumers.

## Delivery

Concurrent work: `change/ent-retire-daily-steps` (2 commits) and `design/usg-metering` (4 commits) touch none of these files; Story Play renewal is already on `main`. The only shared files are the migration stream and its snapshot, so this initiative takes the next migration number at merge time and regenerates if another lands first.

Planned issues after baseline (sizes indicative): TP-01 store requirements and failing specification tests; TP-02 store implementation; TP-03 Story Play cutover; TP-04 Document Collections cutover; TP-05 migration 0024 with the reconstruction test; TP-06 requirements and documentation reconciliation. TP-03, TP-04 and TP-05 land together (one schema change); they are separate issues for review, one merge.

## Verification design

Real PostgreSQL for everything below except the codec; codec and consumer specification suites stay as they are.

- One mechanism: both consumers import the store; no table other than `stored_text` holds frames (schema check).
- Standalone scope without any collection or story row.
- Round trip of raw, zstd and delta texts; empty text; 32-deep historical chain; 34-row chain refused as corrupt.
- Concurrency: N concurrent writers against one base never exceed 16 live dependents; a write concurrent with `eraseScope` either commits first and is erased, or lands erased.
- Cross-scope: a base in another scope is refused by the foreign key; a read naming another scope's id returns `missing`.
- States: missing, corrupt (bad digest, broken chain), empty and erased are distinct.
- Erasure: individual erasure with live dependents leaves them `present` and exact; whole-scope erasure; tombstone update refused by the trigger; same text rewritten after erasure gets a new id and the old stays erased.
- Search and grep do not return text of an erased body, even with the projection row present.
- Rollback: a publication transaction that fails after writing texts leaves no texts and no references.
- Retained: DC edition, search and grep suites; Story Play recovery, settlement and publication suites; the late-write case as a new failing SP-130 test.
- Migration: reconstruction test above; structure gate; migration review suite.

## Decisions for the owner

- **D1 Placement.** Recommended: evolve `@offscreen/text-versioning` to own the store as well as the codec. One cohesive package for one frame format and its persistence, no new package, and the architecture law's default ("start as one cohesive package"). Alternative: a new foundation package (`@offscreen/text-store`) beside a still storage-free codec; it keeps TV-18 intact at the cost of one more package and a split policy (the 33-row read bound would live away from the chain policy it must match).
- **D2 Document Collections reuse and erasure reach.** Recommended: DC keeps one text per document lineage (unchanged body keeps its text id) and stops reusing a text across documents by digest. When DC-66 is built, erasing a version's body then reaches exactly the versions of that document that carry it. Bodies already shared across documents by today's digest model stay shared after migration (development data only). Alternative: keep digest reuse across documents in a collection, so erasure of one body reaches every document holding it; that is a product statement for DC-66 and stays open.
- **D3 Cutover.** Recommended: one migration that copies, asserts and drops the old tables, no coexistence period. There is no production data; the in-migration assertions and the reconstruction test make the drop non-silent. Alternative: keep the old tables read-only for one release and drop them in a later migration.
- **D4 Runtime update grant.** Recommended: give the runtime column-level `UPDATE` on stored texts, bounded by the guard trigger, replacing DC-70's "runtime cannot update content" with "the runtime changes content only by erasure, and never revives it". Needed for row locks and for erasure in both consumers.

Not asked: who may invoke erasure (unchanged, open), retention periods, any user-facing deletion.

## Risks

- **Migration of real local databases.** The migration rewrites both content tables. Mitigation: assertions abort on mismatch; reconstruction test; read-only reconciliation command for the owner's own database.
- **DC re-keying churn** across search and grep is the largest change by lines and the likeliest place for a regression. Mitigation: the existing DC search, grep and exact-read suites stay unchanged as the judge.
- **Erasure materialization runs codec work under the scope lock.** Bounded (16 × 8 MiB, sequential), only on a path no caller can reach today; it blocks writers of that one scope while it runs.
