# LIB-D01 E1 | Managed collections slice (first playable)

**Standing:** author candidate, 2026-12-05, by the Wave V central owner (Claude Code), who now holds LIB-D01. Baseline `main` `06e5cffe0`. **Off the first-playable path since [review 01](../../committee/domain-wave-v/first-playable-review-01.md) M8:** the first playable stores passages and notes as text refs on publication rows. This slice is the design for when document browsing, reference attachments or forks need a story collection; it backfills versions pointing at those same text revisions. It was written as the slice the CAM E1 would need. It narrows [COLLABORATION §8.3](COLLABORATION.md#83-managed-scope-and-atomic-commit-offer-to-camdomfnd) to what the first slice uses and confirms the API there. Ordinary collaborative collections remain a parallel E1 slice (§6). **Not frozen, defended, ratified or commissioned.**

## 1. Scope

A **managed collection** is created and written only by its trusted manager: server code in another package, such as Story Play for one story. It has no grants, public access or ordinary routes; every ordinary operation refuses it. Generic and game-free: the package knows a manager *scope ID* and opaque document *kind* labels, nothing about stories.

In this slice: create, prepare and commit an edition inside the caller's transaction, list documents at an exact edition, and read a document (whole or a UTF-16 range). Not in it: rename, remove, grants, public access, search, history browsing UI, ordinary collections.

## 2. Relations (five of the eventual six)

```sql
CREATE TABLE document_collections (
  id uuid PRIMARY KEY,
  mode text NOT NULL CHECK (mode IN ('ordinary','managed')),
  manager_scope_id uuid,                                   -- set iff managed; immutable
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((mode = 'managed') = (manager_scope_id IS NOT NULL)),
  UNIQUE (manager_scope_id)                                -- one managed collection per scope in E1
);
CREATE TABLE collection_editions (
  collection_id uuid NOT NULL REFERENCES document_collections(id),
  edition int NOT NULL CHECK (edition >= 0),               -- 0 = genesis (empty)
  operation_id uuid,                                       -- null only for genesis
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (collection_id, edition)
);
CREATE TABLE collection_documents (
  id uuid PRIMARY KEY,                                     -- allocated by the trusted caller
  collection_id uuid NOT NULL REFERENCES document_collections(id),
  UNIQUE (collection_id, id)
);
CREATE TABLE collection_document_versions (
  version_id uuid PRIMARY KEY,                             -- opaque, used for compare-and-set
  collection_id uuid NOT NULL, document_id uuid NOT NULL,  -- scoped FK to collection_documents
  from_edition int NOT NULL, to_edition int,               -- half-open [from, to)
  path text COLLATE "C" NOT NULL,                          -- logical label, not authority
  kind text NOT NULL CHECK (kind ~ '^[a-z][a-z0-9-]{0,31}$'),  -- caller-defined opaque label
  title text,
  text_id uuid NOT NULL, text_generation int NOT NULL, text_revision_id text NOT NULL,  -- TextRevisionRef
  CHECK (to_edition IS NULL OR to_edition > from_edition)
);
CREATE UNIQUE INDEX ON collection_document_versions (collection_id, document_id) WHERE to_edition IS NULL;
CREATE UNIQUE INDEX ON collection_document_versions (collection_id, path) WHERE to_edition IS NULL;
CREATE INDEX ON collection_document_versions (collection_id, from_edition);
CREATE TABLE collection_operations (
  collection_id uuid NOT NULL, operation_id uuid NOT NULL,
  request_sha256 bytea NOT NULL,
  result_edition int NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (collection_id, operation_id)
);
```

`collection_grants` is added by the ordinary collaboration slice (§6). Managed collections never have grants.

## 3. API (server-only; no HTTP route reaches it)

```ts
type Manager = Readonly<{ scopeId: string }>;            // trusted value from the caller's own authorization
type Change =
  | { op: 'create'; documentId: string; path: string; kind: string; title?: string; text: string }
  | { op: 'revise'; documentId: string; expectedVersionId: string; text: string };

createManagedCollection(tx, manager, { collectionId }): Promise<{ collectionId; edition: 0 }>
prepareManagedEdition(db, textVersioning, manager, { baseEdition, operationId, changes }): Promise<PreparedEdition>
commitManagedEdition(tx, manager, prepared): Promise<{ edition: number; versions: { documentId; versionId }[] }>
listManagedDocuments(db, manager, { edition, kind?, cursor?, limit }): Promise<Page<DocumentMeta>>
readManagedDocument(db, textVersioning, manager, { edition, documentId, range? }): Promise<DocumentText>
```

- **`createManagedCollection`** inserts the root and genesis edition 0 inside the caller's transaction. A duplicate `manager.scopeId` is an integrity error, because the caller's own replay check runs first.
- **`prepareManagedEdition`** runs **outside** SQL locks:
  - it validates the changes: ≤ 16 per edition, unique documents and final paths, text well-formed and ≤ 512 KiB, `revise` targets existing at `baseEdition`;
  - it writes immutable text through `TextVersioning.create` / `revise` and computes the request digest;
  - it returns a process-local prepared value.

  Preparing is not permission to commit. Orphaned text from an aborted commit is unreachable and harmless (no garbage collection in E1).
- **`commitManagedEdition`** is SQL-only, inside the caller's transaction, after the caller has locked its own root:
  1. Lock the collection root.
  2. Verify the manager scope, that `baseEdition` is still the latest, and each `expectedVersionId` is still current.
  3. Replay: if `(collection, operationId)` exists with the same digest, return the stored result; a different digest is a conflict.
  4. Close revised intervals, insert the new versions and edition `base + 1` and the operation row.

  Any failure throws and aborts the caller's whole transaction. An edition with zero changes is allowed: a managed caller may need a boundary with no document change.
- **Reads** resolve an exact edition through interval membership, fetch text outside SQL, and verify the manager scope. No result exposes text references, storage keys or other scopes. `range` follows the [UTF-16 range contract](COLLABORATION.md#82-exact-source-and-range-contract-offered-to-retrievalstowsp).

**Kinds:** the package treats `kind` as an opaque filter label. Story Play uses `manuscript` and `note` and projects only `manuscript` to players. Player-visible document browsing (STR-08) later needs real managed projection classes, designed with CAM at that point.

**Manager binding (review M8):** a `Manager` must not be a plain value any package can build. It is created only by `bindManager(scopeId)` from a server-only subpath (`./managed`). The module graph and lint restrict that subpath to the declared managing package (`@offscreen/story-play`), and every exported function rechecks `mode = 'managed'` through one internal guard used by all queries.

**Lock order:** a caller lock comes first, then collection roots in UUID order (ownership map), and there is never a reverse edge. The first slice locks exactly one managed collection per transaction.

## 4. What this gives Story Play

| CAM need | Function |
| --- | --- |
| Create the story's collection with the story | `createManagedCollection` in `startStory`'s transaction |
| Passage + notes as one edition with the publication | `prepareManagedEdition` (in the Activity), then `commitManagedEdition` in the publication transaction |
| Writer context: last passages, all notes | `listManagedDocuments(kind)` + `readManagedDocument` at the head edition |
| History reading | `readManagedDocument` at the publication's exact edition |
| Lost acknowledgement | Caller readback of its own publication; the operation row makes a commit retried under the same `operationId` idempotent |

## 5. Proof cases (NOT RUN)

Covered cases:
- An ordinary route refuses a managed collection.
- A wrong manager scope is denied.
- A stale base edition and a stale `expectedVersionId` are refused.
- A replay with the same operation and digest returns the same edition; a different digest conflicts.
- A caller transaction rollback after commit leaves no edition.
- Two concurrent commits on one base: one wins.
- The exact historical edition still reads the old text after a revise.
- Path collision within one edition is refused.
- 512 KiB + 1 is refused before any write.
- A UTF-16 range does not split a surrogate pair.
- Genesis reads as empty.
- Interval queries use their index (EXPLAIN) with 1,000 manuscript documents.

## 6. Ordinary collaboration slice: changes required by the central decisions

The [collaboration candidate](COLLABORATION.md) stays the basis, adjusted as follows:

- **O1 live public:** remove `collection_releases`, `createRelease`, `withdrawRelease` and `withdrawAllPublic`. Public is a grant-like row in `collection_grants` (`user_id` null, role `reader`, with its own floor). Turning public off revokes that row, and turning it on again creates a new row and floor. The "worked history example" collapses to: public reads `edition >= public floor` while public access is on.
- **O3:** no `document_id` in `collection_grants` for E1, so no direct-document projections or document-only lanes. Add per-document grants later as a nullable column.
- **C1:** readers may attach a collection to a story they configure and copy it. Owners are equal and at least one owner always exists. Editors cannot change sharing.
- Interval membership, version-UUID compare-and-set, UTF-16 ranges, operation receipts and root serialization are kept unchanged.

This slice proceeds in parallel with the managed slice and gates no first-playable work. It needs AUTHZ-D02 before any route goes live.
