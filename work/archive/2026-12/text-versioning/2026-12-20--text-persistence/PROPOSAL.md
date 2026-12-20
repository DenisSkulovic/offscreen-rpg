# Versioned text persistence | design proposal

**State:** Done

**Revision:** E1, revision 5. **Standing:**

- Review 01 asked for changes to revision 1 (`c46a630dc`), and [review 02](reviews/design-review-02.md) approved revision 2 (`20afb5712`).
- The owner accepted the direction on 2026-12-20, decided D1 and D3, modified D4, and asked for five corrections ([owner corrections](#owner-corrections-2026-12-20)).
- Revision 3 (`f1d49ad16`) applied those corrections. [Review 03](reviews/design-review-03.md) approved its changed safeguards with conditions (R3-H1, R3-M1 to M4).
- Revision 4 (`1540e024e`) closes those conditions in place. The [closure check](reviews/design-review-03-closure.md) confirmed every condition closed, with two Low items for TP-02.
- The owner approved the direction and decisions at revision 4 (`e4ebf402d`), subject to two focused corrections (2026-12-20). The owner also adopted the future DC-66 semantics: erasure reaches every occurrence sharing the stored body within its collection, and surviving delta dependents are kept byte for byte. Revision 5 makes the two corrections. [Review 04](reviews/design-review-04.md) approved them with conditions, and its [confirmation](reviews/design-review-04-confirmation.md) approved their closure at `79ac208b6`.
- **Baselined 2026-12-20.** This revision is the approved baseline. TP-01 writes it into the requirement sets ([epic plan](implementation/EPIC.md)).

Baseline: `main` a8bd45047; rechecked against `origin/main` 9f7214fca, which has no change in scope.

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

**Logical identity is a stored text id**, a uuid, never a digest. A digest is a content check, not a key and not a credential. A stored text's text and digest never change, and its frame changes only as the database guard admits: erasure removes it.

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
  check  erased_at is not null or base_id is not null or depth = 0
```

- **No polymorphic key.** `text_scope.id` is an opaque id its consumer chooses; it has no foreign key to `story` or `document_collection`. Consumer rows tie it to their entity with a composite foreign key `(consumer scope column, text id) → stored_text(scope_id, id)`, so a passage of story S can only name a text of scope S:
  - DC: `collection_document_version (collection_id, body_text_id)` and `collection_search_text (collection_id, text_id)` reference `stored_text(scope_id, id)`. `collection_search_chunk (collection_id, text_id)` references `collection_search_text(collection_id, text_id)` with the existing cascade, so a chunk belongs to a search text of the same collection, which belongs to a text of that collection (review 04 R4-M2).
  - SP: every text reference is composite, so a record of story S can name only a text of scope S. Story Play's records reach their story through attempt and step today (`model call → attempt → step → story`), which no single-column key can check. The story id is therefore carried down the ownership chain by composite keys, the conventional key-propagation pattern (owner correction 2, 2026-12-20):

    | Table                      | Gains                                        | Composite foreign keys (replacing the single-column ones)                                                                                                   |
    | -------------------------- | -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
    | `story_step`               | `unique (story_id, id)`                      | none; target only                                                                                                                                           |
    | `story_attempt`            | `story_id` not null, `unique (story_id, id)` | `(story_id, step_id) → story_step(story_id, id)`                                                                                                            |
    | `story_model_call`         | `story_id` not null                          | `(story_id, attempt_id) → story_attempt(story_id, id)`; `(story_id, input_text_id)` and `(story_id, result_text_id) → stored_text(scope_id, id)`            |
    | `story_tool_call`          | `story_id` not null                          | `(story_id, attempt_id) → story_attempt(story_id, id)`; `(story_id, result_text_id) → stored_text(scope_id, id)`                                            |
    | `story_workspace_revision` | `story_id` not null                          | `(story_id, step_id) → story_step(story_id, id)`; `(story_id, attempt_id) → story_attempt(story_id, id)`; `(story_id, text_id) → stored_text(scope_id, id)` |
    | `story_passage`            | none (has `story_id`)                        | `(story_id, text_id) → stored_text(scope_id, id)`                                                                                                           |

    A nullable reference (`result_text_id`, a deleted revision's `text_id`) uses the default `MATCH SIMPLE`, so null stays allowed and a non-null value must be in the story's scope. Every insert site already holds the story id, so transaction boundaries and lock order do not change, and each insert writes one more column. The text-writing sites in the lock map hold it as their `putTexts` scope. The one insert that writes no text, `recordNotInvoked` (`workspace/tool-calls.ts`), records never-invoked tool calls for `settle.ts` outside any transaction. It gains a `storyId` parameter from `settle`'s `input.storyId`; it still writes no text and takes no lock (review 04 R4-M1). The existing key `(attempt_id, tool_call_key) → story_tool_call(attempt_id, effect_key)` of a workspace revision stays, and its attempt is tied to the story by the new composite key. An attempt whose step does not exist cannot occur under the existing foreign key; the migration nevertheless stops on one (R4-L1). A cross-story reference is refused by PostgreSQL, not by application code.
- **Scope rows are created on first write or first erasure**, so neither consumer changes how it creates stories or collections. The migration backfills the existing ones.
- **Immutability is enforced by PostgreSQL (D4).** Two kinds of protection apply:
  - _Grants._ The runtime gets `SELECT, INSERT` and `UPDATE (encoding, base_id, depth, chain_bytes, payload, erased_at)` on `stored_text`, and `SELECT, INSERT, UPDATE (erased_at)` on `text_scope`. It gets no `DELETE` or `TRUNCATE` on either. Identity, scope, digest, size and creation time are immutable to the runtime by grant. The frame columns are grantable so that the DC-66 transition below needs no grant change, but the triggers forbid changing them today (review 03 R3-M2).
  - _Guard triggers_ (`BEFORE UPDATE` on both tables, `BEFORE INSERT` on `stored_text`) admit only one-way transitions and raise on anything else, whatever role issues the statement:
    - **`stored_text` update:** the only admitted update is live → erased (`erased_at` set, `payload` and `base_id` null; `encoding`, `depth`, `chain_bytes` and every other column unchanged). An erased row admits no update, so revival is impossible. A live row's frame can be neither replaced nor rebased.
    - **`text_scope` update:** only `erased_at` from null to a value. It can never be cleared or moved, and `id` never changes. `eraseScope` issues no update on an already erased scope (below), so erasing twice is a no-op, not an error (review 03 R3-M1).
    - **`stored_text` insert:** the trigger reads the scope row `FOR SHARE` and admits only an erased row into a scope whose `erased_at` is set. `FOR SHARE` conflicts with the row lock `eraseScope`'s update takes, so a live insert and a concurrent erasure serialize on that one scope row even if the writer took no caller lock. The guard therefore does not depend on the caller contract (review 03 R3-M3). Shared locks do not block one another, so writers of a scope do not serialize, and nothing is locked beyond that one scope. This rests on PostgreSQL row-lock semantics; a two-connection test proves it before TP-02 relies on it.
  - The triggers are hand-written SQL in the migration, created after its data steps so they never block the migration's own copy (review 03 R3-L1). Drizzle does not model them, so a migration test asserts that they exist and that each forbidden transition raises.
  - **The extension DC-66 will need** is one further admitted update, specified [below](#how-dc-66-is-met-later) and not built now. A live row may become a raw root frame (`encoding` `raw`, `base_id` null, `depth` 0, `chain_bytes` 0) whose `encode(sha256(payload), 'hex')` equals its unchanged digest, and only when its base is erased. PostgreSQL verifies the bytes against the digest, so even that transition cannot replace content. Adding it is a later migration that replaces the guard function; no grant, column or identity changes.

## Operations

**Caller contract.** The caller holds, in its transaction, a lock that serializes every write and erasure of the scope. Both consumers already do: Story Play's `lockStoryRoot` and Document Collections' `lockRoot`, taken before any content write. Apart from the insert guard's shared lock on the scope row, the store takes no locks of its own. Every statement below is issued after that lock, so in READ COMMITTED each one sees every write and erasure committed before the lock was granted.

| Operation                                       | Runs                                                                                                                          | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `prepareText(text, base?)`                      | no database work: before the caller's lock, or under it when the delta base is known only there (Document Collections, TV-28) | Digest, full frame, and a delta when a base text is given (today's Story Play `prepareText`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `putTexts(tx, scopeId, prepared[])`             | caller's transaction, under the caller's lock                                                                                 | `insert into text_scope (id) … on conflict do nothing`, then reads `erased_at` in a new statement. In an erased scope each text is stored already erased (id, digest, size and the prepared frame's encoding name, depth 0, no frame), and the call reports the scope as erased, so the caller never treats the write as a live result (review 02 M2, L1). Otherwise it reads each base's depth, chain bytes, digest, live state and live dependents, keeps a delta only when the base is live, has the prepared digest and `deltaAllowed`/`acceptDelta` admit it (counting dependents added earlier in the same batch), and stores the full frame otherwise, so a write never fails for physical reasons. Returns `{ erased, ids }`, the new ids in input order. |
| `scopeErased(executor, scopeId)`                | any executor; under the caller's lock when it gates a write                                                                   | Whether the scope is erased. It is the single fact a consumer consults before content-bearing work (review 03 R3-H1).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `liveTextsByDigest(executor, scopeId, digests)` | any executor                                                                                                                  | The live text id of each digest in the scope, if any; when several live texts share a digest, the earliest by `created_at`, then `id` (review 02 L2). Document Collections' reuse uses it, under `lockRoot`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `readTexts(executor, scopeId, ids)`             | any executor                                                                                                                  | One recursive statement for all ids, bounded at 33 rows per chain, then a root-first decode with a shared-ancestor memo (64 MiB per call, from DC). Each id is `present` (with its text, possibly empty), `erased`, `missing` or `corrupt`; an id of another scope is `missing`. `CodecBusyError` propagates.                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `eraseScope(tx, scopeId)`                       | caller's transaction, under the caller's lock                                                                                 | `insert into text_scope (id, erased_at) values (…, now()) on conflict (id) do update set erased_at = excluded.erased_at where text_scope.erased_at is null`. This covers a scope with no texts yet, and on an already erased scope it updates nothing. Then, in a new statement, it tombstones every live text of the scope (frame and base removed). It does no codec work.                                                                                                                                                                                                                                                                                                                                                                                      |

**Entry points (D1).** `@offscreen/text-versioning` stays the codec alone, storage-independent and with its current exports. The package is CommonJS, like `@offscreen/db` and both consumers, so their foreign keys to `stored_text` and their queries share one set of Drizzle types; ES-module consumers import it unchanged (TV-16). `@offscreen/text-versioning/store` exports the operations above, for server code. `@offscreen/text-versioning/db` exports `textScope` and `storedText` for the migration registry and consumers' foreign keys. Only the two subpaths import `@offscreen/db` and `drizzle-orm`, so a codec-only importer (the API's error mapping) loads no database code.

**Not in the store:** what a text means, authorization, which earlier text a consumer reuses or uses as a delta base, the search projection and its use as a decode shortcut, when erasure may happen, and how writers are serialized.

### How DC-66 is met later

DC-66 (erasure of one document version's content) stays a protected requirement. Its operation and authority are not built in this increment, and the storage contract already supports it. Building it later needs **no change of identity, tables, columns, grants, reuse or chain model**. It needs one store operation (`eraseTexts`), a migration that replaces the guard function to admit the one transition above, and Document Collections' own operation (review 03 R3-M2):

- **Reach follows from DC-66 itself.** DC-66 requires that afterwards "no search or grep returns its text". A byte-identical body in another version or document of the same collection would return that text, so erasure must reach every live occurrence of the content within the collection. Document Collections' digest reuse already gives all those occurrences one text id, so the erasure is one tombstone. Every version and edition holding it then reads `erased`, which is what DC-66 asks. Copies in other collections (copies, forks, adoptions) are other scopes. Whether a withdrawal reaches them is the open question DC-66 already records.
- **Surviving delta dependents stay readable.**
  - `eraseTexts(tx, scopeId, ids)`, under `lockRoot`, decodes each live dependent of an erased text (at most 16 direct dependents per text, one at a time) before the tombstone. It then rewrites each one as a **raw** root frame.
  - The trigger extension admits that rewrite only when the base is erased, the digest and size are unchanged, and `sha256(payload)` equals the digest. PostgreSQL therefore proves that the surviving content is byte-identical.
  - Dependents further down the chain keep their recorded depth and chain bytes as upper bounds.
  - The guard cannot stop a tombstone of a base that still has live dependents, because whole-scope erasure does that legitimately in one statement. `eraseTexts` is therefore the protection, and the DC-66 design tests it (review 03 R3-L2).
- **Failure is atomic.** A `CodecBusyError` (TV-14) or any other error rolls the whole erasure back: nothing is half-erased, the operation reports a transient failure, and it can be retried. Time under `lockRoot` is bounded by 16 decodes and raw writes per erased text, each at most 8 MiB, plus a batch limit the DC-66 design sets.
- **Derived data.** Document Collections deletes the erased text's search rows in the same transaction. Reads already join live rows only, so a missed row returns nothing.

What waits for the DC-66 decision: who may invoke it, and whether withdrawal reaches other collections. Nothing in the store or schema waits for it.

### Concurrency and lock order

- The store adds no serialization of writers. The only lock it adds is the insert guard's `FOR SHARE` on the one scope row, which other writers share and only that scope's erasure waits on. Writes and erasure of one scope are serialized by the consumer's existing root lock, so the dependents bound, base liveness and the erased check hold without row locks. Independent stories and collections never wait on each other.
- **Every write, scope creation, reuse lookup and erasure runs under the consumer's root lock.** Verified at a8bd45047:

  | Path                                                                                                            | Unit | Lock taken before the text write                                   |
  | --------------------------------------------------------------------------------------------------------------- | ---- | ------------------------------------------------------------------ |
  | Model input (`model-call/store.ts`)                                                                             | SP   | `lockStoryRoot`                                                    |
  | Settlement of a model result (`model-call/settle.ts`)                                                           | SP   | finance transaction, then `lockStoryRoot`                          |
  | Tool result (`workspace/tool-results.ts`)                                                                       | SP   | `lockStoryRoot`                                                    |
  | Workspace revision (`workspace/file-commit.ts`)                                                                 | SP   | `lockStoryRoot`                                                    |
  | Passage publication (`publication/publish-proposal.ts`, via `publish-step.ts`)                                  | SP   | `lockStoryRoot`                                                    |
  | Prepared opening (`publication/publish-prepared.ts`, via `commands/start-prepared.ts`)                          | SP   | the story is created in the same transaction, then `lockStoryRoot` |
  | Story erasure (`progress/erase-story.ts`)                                                                       | SP   | `lockStoryRoot`                                                    |
  | Ordinary and managed edits, including reuse lookup (`documents/edit.ts` `commitEdit`, via `managed/managed.ts`) | DC   | `lockRoot`                                                         |

  Scope creation happens inside `putTexts` and `eraseScope`, so it is covered by the same locks. On its own it is also race-free, because it is a primary-key upsert. There is no new global or serializing lock (the scope row's shared lock is per scope and shared by writers), and no change to who owns a transaction.

- **Lock order:** the [lock order](../../../../../docs/system/data-integrity.md#invariants) gains one sentence: "The stored-text store's writes run under the owning unit's lock, in that unit's group; its only own lock is a shared lock on the written scope's row, taken last." Story Play's settlement writes its text after Usage rows (group 6). That order is safe today only because the Usage advisory lock (group 1) serializes every finance transaction; the sentence says so (review M3).

### Erasure and deduplication

- **Logical erasure** tombstones the row: frame and base go; id, digest, size and state stay (permitted by [privacy](../../../../../docs/system/privacy-and-data-lifecycle.md#erasure)). A tombstone is never revived, and digest reuse never returns it (`liveTextsByDigest` sees only live texts), so a later write of the same text gets a new id.
- **Whole-scope erasure leaves no surviving dependent,** because every text of the scope goes at once and later writes into the scope are stored erased.
- **Deduplication is scope-local, never global.** Document Collections keeps today's reuse: a body whose digest already has a live text in the collection reuses that text id. Story Play does not reuse. Nothing is shared across scopes, so nothing is shared across users. Logical identities are never merged.
- **Derived copies cannot resurrect text.** DC's decode shortcut, search and grep read `collection_search_text` only joined to a live `stored_text` row, so a tombstoned text is never returned from the projection even if its row still exists.
- **Replay and recovery** return committed records whose text reads `erased`; no path reads text from anywhere but `stored_text`.
- **Authority unchanged.** Story Play's `eraseStory` calls `eraseScope` in place of `eraseStoryTexts`. Document Collections calls no erasure, so DC-66 stays `not built` with no caller.

### Late work after a story is erased

A Story Play attempt notices cancellation by polling between steps (`attempt/cancellation.ts`), outside any lock, so work can be in flight when `eraseStory` commits. The required outcome (SP-130, SP-131, SP-64 and privacy "erasure is not undone"):

- **Money settles regardless of content.** The settlement transaction still reports the provider attempt to Usage and records clearance exactly as now. Settlement never reads or needs the output.
- **One fact decides: the scope is erased.** `text_scope.erased_at`, read through `scopeErased` under `lockStoryRoot`, is the single fact every content writer consults (review 03 R3-H1). The attempt's `cancel_requested_at` is not enough: `eraseStory` sets it only on `running` attempts, and fails other non-final attempts without it. A settlement in recovery, for example, could miss the flag. The flag remains the stop signal the running executor polls.
- **Erased output is never stored readable, returned or copied.** Inside its transaction, after `lockStoryRoot`, settlement calls `scopeErased`. Today `settle` decides from a `cancelled` flag read before its transaction; that is the defect. When the scope is erased, or the attempt's cancellation is set (re-read after the lock, never taken from the in-memory row), settlement:
  - records the call as `settled`, with no result text, no result digest and its evidence;
  - writes no text;
  - returns `failed / cancelled`.

  `model-step` then emits no live preview and returns no observation to the agent, so the output never reaches the continuation, the preview channel or publication.

- **Other in-flight writers** (model input, tool result, workspace revision, publication) apply the same check under the story lock and the same outcome. A model input that cannot be stored is never sent. A tool whose effect already happened records the call row with no result text, and the agent receives `cancelled`. Publication refuses an erased story as it refuses a cancelled attempt (`publish-step`, `Cancelled`), and the plan confirms that this check runs under the lock.
- **Backstop.** If a path misses its check, `putTexts` reports `{ erased: true }`, and every Story Play caller treats that exactly as the cancelled outcome above, never as a stored result. The `BEFORE INSERT` guard refuses any live text in an erased scope regardless of locks. A missed check, a race or a forgotten lock therefore cannot leave readable text or return it.
- **Inspection** reads stored texts and therefore shows `erased`. Output that was previewed or observed before the erasure committed is a derived copy, which privacy already requires to be disposed of before erasure is reported complete. That obligation is unchanged here.
- **Erasure before any text exists.** `eraseScope` creates the scope row already erased, so a later first write lands erased.

## How each consumer changes

**Document Collections.**

- `src/content/content.ts` (401 lines) is deleted. What stays in DC is genuinely DC's: choosing the predecessor version's text as the delta base; reusing a live text of the same digest (`liveTextsByDigest`); reading verified search text first as a decode shortcut (`indexedTexts`, now joined to live rows).
- `collection_document_version.body_sha256` becomes `body_text_id`; the digest is read from `stored_text`, which owns it. That join is by primary key, one probe per version row, on paths that already join content by `(collection_id, digest)` today, so the access cost does not grow (review M2). Because reuse is kept, search text and chunks stay one per distinct body, as today.
- `collection_search_text` and `collection_search_chunk` are keyed by `text_id` in place of digest.
- Reads map `missing` and `corrupt` to the integrity error (DC-76). `erased` also maps to the integrity error until DC-66 defines its erased read; nothing in DC can erase, so no read sees it.
- DC writes content under `lockRoot`, as today. The runtime's column grant on stored text now covers Collections content too. The guard trigger admits only live → erased, so arbitrary replacement, rebasing and revival stay impossible at the database, as DC-70 requires today (D4).
- `collection_content` leaves the `./db` exports (DC-97).

**Story Play.**

- `src/content/{write,read,erase}.ts` (264 lines) and `db/tables/text.ts` (69 lines) are deleted; callers use the store directly. `settle.ts`, `file-commit.ts`, `publish-*`, `reads/passages.ts`, `inspection/steps.ts` and the workspace readers change imports and handle `missing` explicitly (today folded into `corrupt`).
- `story_passage` gets a composite key to its text; the other references move from `story_text` to `stored_text` with the same ids.
- Publication still decodes the sealed workspace texts, and Document Collections encodes them as deltas against the Library's current bodies. Frames cannot be copied across scopes, and copying would give worse chains, so publication does no avoidable decode or re-encode.

## Migration

**Data status (review H4).** No deployment holds data worth preserving outside developer machines. The release definition runs on a local Kind cluster ([deployment](../../../../../docs/architecture/deployment.md)). Story writing cannot run there yet ([deployment](../../../../../docs/architecture/deployment.md), "Temporal … not part of it yet"). Public hosting and real customer data need their own authority, which has not been given ([roadmap](../../../../../ROADMAP.md)). The data that exists is developer data in local Compose and Kind databases. The expand, backfill and contract sequence of `stack-data.md` exists for production-affecting changes and is not needed here (D3).

Two forward migrations after Billing's `0025` (see [Delivery](#delivery) and the epic's [migration split](implementation/EPIC.md#the-migration-split)), generated by `drizzle-kit` and completed by hand as migration 0005 was: `0026_text_store` performs step 1 on empty tables; `0027_text_store_cutover` performs steps 2 to 7 in one transaction with the guards in force, then adds the composite keys and drops the old tables:

1. Create `text_scope` and `stored_text`, the grants and the guard triggers.
2. Scopes: every `story_id` of `story_text` and every `collection_id` of `collection_content`.
3. Copy `story_text` → `stored_text` with the **same ids**, payloads, encodings, bases, depths, chain bytes and erased states.
4. **Erased stories, from authoritative lifecycle evidence** (review 02 M4). There is no story-level erasure record today, so the migration reads the two facts only `eraseStory` writes:
   - `story_text.erased_at`: only `eraseStoryTexts` sets it, and it sets it on every text of the story at once.
   - `story_attempt.cancel_requested_at`: only `eraseStory` sets it.

   Neither revocation nor any other path writes either column today (a code fact verified by grep at a8bd45047; the runtime role could write `cancel_requested_at`, so this is evidence of what the code did, not a database guarantee). A story with either fact gets `text_scope.erased_at` (the earliest such time), **including a story that had no texts when it was erased**. This covers only stories with a stored text or an attempt that was running at erasure. An erasure of a story with neither leaves no fact in any table and is undetectable; that is accepted, because `eraseStory` has no application caller (below). `eraseStory` is exposed to no application caller (only to Story Play's own tests), so no developer database is expected to hold an erased story at all. The migration **stops**, naming counts only, on any genuinely ambiguous case:
   - a story with both erased and live texts (a leaked late write, or corruption);
   - a story whose attempt carries `cancel_requested_at` but which still has a live text (a leaked late write).

   It never erases, revives or discards a text to resolve one of these cases.

5. Copy `collection_content` → `stored_text` with a new id per `(collection_id, digest)`, kept in a map table (an ordinary table created and dropped inside the migration, because the migrator role has no `TEMPORARY` privilege). `collection_content` has no creation time, so these copies take the store's default; bases are remapped through it. Versions and search rows get their text id through the same map, so a body shared by several versions stays shared exactly.
6. **Assertions in the same transaction**, each aborting the migration on mismatch:
   - Text rows: counts per scope, and for every source row a target with the same digest, byte length, encoding, payload bytes, erased state and base digest.
   - References: every `collection_document_version` row's `body_text_id` resolves in its collection to a text whose digest equals its old `body_sha256`.
   - Derived rows: the `collection_search_text` count per collection is unchanged, and each row's `text_id` has the digest of its old key. The `collection_search_chunk` count per collection is unchanged.
   - Story Play: every passage, model call, tool call and workspace revision still names an existing text of the same id. Its foreign key is validated on retargeting.
   - Erasure: every story with erasure evidence has an erased scope, and every text in an erased scope is erased.
   - Scope consistency: `story_id` is backfilled down the chain (attempt from its step, then model and tool calls and revisions from their attempt or step). Before the composite keys are added, every text a Story Play record names is checked to belong to that record's story, and every document version's and search row's text to that row's collection. A mismatch **stops** the migration, naming counts only; it is never repaired.
7. Retarget Story Play's foreign keys, drop `body_sha256` and the digest keys, then drop `story_text` and `collection_content`.

**Proof by reconstruction:** a real-PostgreSQL migration test builds the 0023 schema and seeds both old tables with codec-produced raw, zstd and delta chains. The seed includes a 32-deep chain, DC bodies shared by several versions and searchable texts with chunks, an erased Story Play story, a story erased while its opening attempt ran and before any text existed, and an empty text. The test migrates, then checks that every id reads back to the exact original text and digest through the new store, and that every reference-level assertion above holds. Further cases seed a payload mismatch and both ambiguous erasure states, and check that the migration aborts and leaves the old tables in place. A read-only reconciliation command decodes and digest-checks every stored text of a database. It is run here only on disposable test databases. Design approval authorizes neither inspecting nor migrating nor resetting any existing database. Applying the migration to a developer database is the owner's own decision and step. Applying it to a shared database is not authorized and not planned. Whether only developer data exists is for the owner to confirm before any such step.

## Requirements changes (written before construction)

- **Text Versioning contract:** gains the store's requirements: scoped identity, the four read states, the caller-serialization contract, write admission and fallback, writes into an erased scope, whole-scope erasure, the database-enforced transitions and no revival, the 33-row read bound (moved from DC-94), and the exports. TV-18 narrows to the codec. "Not required: storing frames" and the storage exclusions are removed. TV-16 stays: the package remains ESM without top-level `await`, and its new dependencies (`drizzle-orm`, `@offscreen/db`) are already loaded by both CommonJS consumers.
- **Document Collections:** DC-67, DC-68, DC-70, DC-76, DC-94 and DC-97 are restated against the store. DC-66 stays `not built` and protected; it records the reach, dependent and failure rules [above](#how-dc-66-is-met-later) as its mechanism. DC-70 keeps its database-level meaning, now through the guard trigger.
- **Story Play:** SP-130 names `eraseScope` and states the complete late-work outcome ([above](#late-work-after-a-story-is-erased)): settlement completes without content, cancelled work stores no readable text and returns none to the continuation, preview or publication. SP-164 maps the store's states, `missing` included.
- **System:** the lock-order sentence above. `information.md` and `building-blocks.md` show the new owner of stored text.

## Alternatives considered

- **Keep two implementations.** Rejected: one mechanism duplicated, with erasure in only one copy.
- **Store all text in Document Collections** (one-document collections for Story Play). Rejected by the brief and on merit: it would give Story Play's private workspace collection semantics, membership and search it must not have.
- **A content-addressed store keyed by `(scope, digest)`.** The smallest change for DC, but the digest becomes the identity, Story Play's identities merge, and erasing one occurrence erases every occurrence. Rejected.
- **A separate physical-payload table with reference counts.** Rejected as unneeded machinery: scope-local reuse plus deltas covers duplicates.
- **Store-owned row locks** (revision 1). Rejected after review 01: both consumers already serialize writers.
- **Immutability by application convention** (revision 2). Rejected by the owner (D4): grants alone cannot prevent revival or frame replacement.
- **Per-text erasure built now.** Deferred: DC-66 has no caller. Its mechanism is fixed [above](#how-dc-66-is-met-later), so building it later is no redesign.
- **A new foundation package** beside the codec, instead of evolving it (D1).

## Repository footprint (proposed, estimated)

Basis: the line counts of the deleted files are measured (`wc -l` at a8bd45047). The new and adapted lines are estimated from the operations above, where `readTexts` and the admission logic move nearly as they are. The count of DC re-keying sites comes from a grep of `bodySha256`, `body_sha256`, `collection_search_text` and `collection_content` in DC `src/`: 81 references in 9 files, outside the two deleted or rewritten files.

| Unit                                     | Change                                                                                                                                                   | Estimate                                                                                                                                                                 |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `packages/foundation/text-versioning`    | new `src/store/` (tables, put, read, erase scope, digest lookup), `./db` export, CONTRACT, README; unit and real-PostgreSQL tests                        | +260 source, +450 tests, +60 docs                                                                                                                                        |
| `packages/platform/document-collections` | delete `content/content.ts` (−401); re-key versions and search in edit, reads, list-by-path, filesystem, adoption, search, grep (81 references, 9 files) | −401, +~170 source; content unit tests move to the store                                                                                                                 |
| `packages/domain/story-play`             | delete `content/*` (−264) and `db/tables/text.ts` (−69); about 10 callers retargeted                                                                     | −333, +~120 source (in-transaction cancellation rechecks; story id on four tables and their insert sites); content integration tests move to the store; race tests R1–R5 |
| `packages/foundation/db/migrations`      | next-numbered SQL and snapshot, with the guard triggers                                                                                                  | generated, plus ~220 hand-written SQL (data, assertions, triggers)                                                                                                       |
| `tools/db-migrations`                    | registry, schema baseline fixture, migration reconstruction test                                                                                         | +~250 tests; fixture regenerated                                                                                                                                         |
| `apps/api`                               | none (already maps `CodecBusyError`)                                                                                                                     | 0                                                                                                                                                                        |
| docs                                     | lock order, information view, building blocks                                                                                                            | small edits                                                                                                                                                              |

Net hand-written TypeScript source: about −210 lines (−734 deleted, about +520 added), with one implementation in place of two and erasure that holds for late writes. These are estimates; the plan replaces them with a file map.

## Delivery

**Concurrent work** (rechecked 2026-12-20 against `origin/main` 9f7214fca, which has no change in this scope since a8bd45047):

| Branch (worktree)                                                               | Shared with TP                                                                                                                                                                                             | Coordination                                                                                                                                                                                                                          |
| ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `change/ent-retire-daily-steps` (Entitlements retirement)                       | Migration `0024`, its snapshot and journal; `tools/db-migrations` schema baseline fixture and registry identity test; Story Play `test/spec/harness.ts` and `REQUIREMENTS.md` (SP-34, 35, 38, 45, 91, 200) | Its migration goes first. TP rebases on it, generates the next number, and regenerates the snapshot and fixture after the rebase, never by hand-merging them. The harness is merged textually. Its SP edits are different statements. |
| `change/usg-d02-01-specification-tests`, `design/usg-metering` (Usage metering) | Story Play `REQUIREMENTS.md` (adds SP-202, SP-203); route-allocation tests                                                                                                                                 | Different statements and tests; textual merge only. If Usage takes a migration first, TP takes the number after it.                                                                                                                   |
| `implementation/story-play-renewal`, `design/story-play-renewal`                | None: nothing ahead of `main`                                                                                                                                                                              | None.                                                                                                                                                                                                                                 |

TP edits Story Play's SP-130 and SP-164, and touches no Usage, Entitlements or Story Play renewal statement. The merge lock and rebase-before-join of the [Git lifecycle](../../../../../.agents/rules/git-lifecycle.md) cover the migration stream.

Planned issues after baseline (sizes indicative):

- TP-01: store requirements and failing specification tests.
- TP-02: store implementation.
- TP-03: Story Play cutover.
- TP-04: Document Collections cutover.
- TP-05: the cutover migration (next free number) with the reconstruction, erasure-evidence and abort tests.
- TP-06: requirements and documentation reconciliation.

TP-03, TP-04 and TP-05 are one schema change: separate issues for review, one merge.

## Verification design

Everything below runs on real PostgreSQL except the codec; the codec and consumer specification suites stay as they are.

- **One mechanism:** both consumers import the store, and no table other than `stored_text` holds frames (schema check).
- **Standalone scope:** a scope with no collection or story row.
- **Round trips:** raw, zstd and delta texts, the empty text and a 32-deep historical chain round-trip exactly; a 34-row chain is refused as corrupt.
- **Admission:** sequential writes against one base never exceed 16 live dependents, including within one batch, and a base of the wrong digest, or an erased base, falls back to a full frame.
- **Cross-scope:** a base in another scope is refused by the foreign key; a read naming another scope's id returns `missing`; a reference to another scope's text is refused by a composite foreign key (below).
- **States:** missing, corrupt (bad digest, broken chain), empty and erased are distinct.
- **Erasure:**
  - Erasing a scope tombstones every text.
  - Erasing an empty scope, then writing, stores the write erased.
  - A write after erasure is stored erased.
  - Rewriting an erased text gets a new id; the old one stays erased and digest reuse does not return it.
- **Late work, as real-PostgreSQL race tests with two connections and controlled interleaving:**
  - R1: erasure commits after settlement read its flag and before its transaction. Usage is settled, the call is `settled` with no result text, no text row exists, `model-step` returns `failed / cancelled`, and the preview sink is never called. This test fails today.
  - R2: erasure commits after settlement commits. The result text reads `erased`, the next model call is not sent, publication returns `cancelled`, and inspection shows `erased`.
  - R3: a tool result and a workspace revision each race an erasure. No live text exists afterwards, and the agent receives `cancelled`.
  - R1b: erasure commits while settlement waits for `lockStoryRoot`. Settlement sees it after the lock and gives R1's outcome.
  - R1c: an attempt without `cancel_requested_at` (not running at erasure, for example in recovery) settles into an erased scope. Settlement returns `cancelled`, and `model-step` returns no output.
  - R1d: the backstop. A writer that skips its check gets `{ erased: true }` and returns the cancelled outcome.
  - R3b: a tool whose effect already happened races an erasure. The call row has no live result text, and the agent receives `cancelled`.
  - R4: a model input write races an erasure. No live input text exists, and the model is not called.
  - R5: erasure of a story with no texts, then a first write. The write lands erased, and the scope row is erased.
- **Erasure across encodings:** tombstoning a raw, a zstd, and every level of a multi-level delta chain (depth 1 to 32, each with its depth kept) is admitted by the check constraints and the guard. After whole-scope erasure every former text reads `erased` (owner correction 1).
- **Scope integrity, negative tests directly against PostgreSQL:** a model call, tool call, workspace revision or passage naming a text of another story; a model call, tool call or workspace revision naming an attempt of another story; a workspace revision naming a step of another story; an attempt naming a step of another story; a document version, search text or search chunk naming a text of another collection; each nullable Story Play reference left null is admitted (`MATCH SIMPLE`); a delta base in another scope. Each is refused by a foreign key.
- **Database guards:** erasing a scope twice succeeds and changes nothing; a live insert concurrent with `eraseScope`, issued without any caller lock, either commits first and is erased or is refused (two connections). Each of the following is refused by PostgreSQL: an update of an erased row, a rebase or frame replacement of a live row, clearing a scope's `erased_at`, a live insert into an erased scope, and `DELETE` or `TRUNCATE` by the runtime role are each refused by PostgreSQL.
- **Derived data:** search and grep never return the text of an erased body, even when its projection row exists (store-level erasure in a test fixture).
- **Rollback:** a publication transaction that fails after writing texts leaves no texts and no references.
- **Retained suites:** DC edition, search and grep; Story Play recovery, settlement and publication.
- **Migration:** the reconstruction and abort cases above, the structure gate and the migration review suite.

## Decisions for the owner

The owner's decisions of 2026-12-20, as applied in revision 3:

- **D1 accepted:** evolve `@offscreen/text-versioning`. The codec entry stays storage-independent; persistence is exposed only through the explicit `./store` and `./db` entry points ([Operations](#operations)). Nothing found so far warrants a separate package: no different runtime, trust boundary or dependency closure for the codec importer, which loads no database code.
- **D3 accepted:** an atomic cutover migration with reconstruction, reference, integrity and erasure verification. Design approval authorizes no migration, inspection or reset of an existing database.
- **D4 modified:** immutability stays database-enforced. Grants cover no `DELETE`, and the guard triggers admit only one-way transitions ([Schema](#schema)). Neither duplicate tables nor an application-code convention is used.

Still the owner's: confirming that only developer data exists, before any migration step on a database. Not asked: who may invoke erasure, retention periods, any user-facing deletion.

## Risks

- **Migration of developer databases.** The migration rewrites both content tables. Mitigation: in-migration assertions at row and reference level abort on any mismatch; the reconstruction and abort tests; and a read-only reconciliation command for the owner's own databases.
- **DC re-keying churn** (81 references) across search and grep is the largest change by lines and the likeliest place for a regression. Mitigation: the existing DC search, grep and exact-read suites stay unchanged as the judge.
- **Guard triggers are a new mechanism in this schema.** Mitigation: they are small, hand-written and tested transition by transition, and the migration test asserts that they exist after every regeneration.
- **Caller contract violation.** A future consumer that writes without serializing its scope could exceed the dependents bound or write live text after erasure. The contract is a stated requirement of the store, the store's tests cover both consumers' paths, and a new consumer is reviewed against it.

## Owner corrections (2026-12-20)

| Owner point                                  | Where it is answered                                                                                                             |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Final correction 1: tombstone-aware check    | [Schema](#schema) `erased_at is not null or base_id is not null or depth = 0`; erasure-across-encodings tests                    |
| Final correction 2: complete scope integrity | [Schema](#schema) key propagation table; migration scope-consistency assertions; negative tests                                  |
| 1. Late settlement after erasure             | [Late work after a story is erased](#late-work-after-a-story-is-erased); race tests R1–R5 ([Verification](#verification-design)) |
| 2. Erased scopes in the migration            | [Migration](#migration) step 4: authoritative evidence, the story with no texts, and the stop cases                              |
| 3. DC-66 stays supportable                   | [How DC-66 is met later](#how-dc-66-is-met-later): no identity, schema or reuse change needed                                    |
| 4. Caller-owned locking                      | The lock map in [Concurrency and lock order](#concurrency-and-lock-order)                                                        |
| 5. Concurrent worktrees                      | [Delivery](#delivery)                                                                                                            |
| D4 modified                                  | [Schema](#schema): guard triggers; [Decisions](#decisions-for-the-owner)                                                         |

Review 03's conditions: R3-H1 is closed by `scopeErased` as the single fact and by the backstop's binding to the cancelled outcome; R3-M1 by the guarded upsert; R3-M2 by the frame-column grant and restated DC-66 cost; R3-M3 by the `FOR SHARE` insert guard; R3-M4 by tests R1b, R1c, R1d and R3b; R3-L1 and R3-L2 by wording. Review 03 could not run branch diffs; the integrator's diffs behind [Delivery](#delivery) were run on 2026-12-20.

Review 02's deferred findings: M2 and L1 are answered in `putTexts`, L2 in `liveTextsByDigest`, M3 by the guard triggers, M4 by migration step 4 and M1 by the lock map. L3, the TV-16 check, is verified before TP-02.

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
| M5 single-column references           | Superseded by owner correction 2: composite keys on every Story Play text reference (Schema).                                                                                                                                               |
| L1 depth after materialization        | Moot: no materialization.                                                                                                                                                                                                                   |
| L2 footprint basis                    | Basis and re-keying count added (Footprint).                                                                                                                                                                                                |
| L3 unique beside primary key          | Annotated (Schema).                                                                                                                                                                                                                         |
