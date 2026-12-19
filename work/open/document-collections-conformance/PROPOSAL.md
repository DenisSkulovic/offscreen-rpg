# DC-CONF-01 | Document Collections: building the unbuilt statements

**State:** Baselined

**Type:** design proposal for the remaining `(not built)` statements of the [Document Collections requirements](../../../packages/platform/document-collections/REQUIREMENTS.md). **Standing:** owner decided 2026-12-10 (D1–D4 as recommended): retirement is built now; public reading, copy and fork wait for the product issue that exposes each. Written against `main` a48423b82 plus part 1 (`7327a1dd0`, DC-42, DC-45, DC-57, DC-76 built). DC-8 is amended and DC-93 added in the requirement set.

## Problem

After part 1, these statements remain unbuilt:

| Group               | Statements                        | What exists today                                                                               |
| ------------------- | --------------------------------- | ----------------------------------------------------------------------------------------------- |
| Retirement          | DC-8                              | `retired_at` column; reads, edits and grants already honour it (DC-9). Nothing sets it.         |
| Public current head | DC-10, DC-11, DC-12, DC-49, DC-65 | `is_public` column, never set; the catalogue refuses `public`.                                  |
| Copy                | DC-13, DC-14, DC-15               | Nothing.                                                                                        |
| Story fork          | DC-36, DC-37, DC-38               | Nothing. Document and version ids are globally unique.                                          |
| Erasure             | DC-66                             | Out of scope: the system requirements forbid exposing it until the lifecycle policy is decided. |

None of these operations has a consumer. No API route, web screen or domain package calls retirement, visibility, copy or fork. The [identity and access requirements](../../../docs/system/identity-and-access.md) list public reading and collection collaboration as not built and owned by the product backlog. The story fork is a "later capability" with an unbuilt [acceptance scenario](../../../docs/product/scenarios/fork-from-the-past.md).

## Requirements read

The statements above and their constraints: DC-5 (only Owners change visibility and lifecycle), DC-9, DC-30–31 (operation identity), DC-63–64 (adoption), DC-67–72 (owned data), DC-73–83 (invariants), DC-84–90 (bounds). The sources are the ratified LIB E1 §2–§4 and E2 §1 cited by the requirement set. LIB E1 sets the access table: the public may read the current head and nothing else; an _authenticated_ public reader may adopt or copy; the public never edits. Copy is subject to the consumer's admission and to content-use rights.

## Designs

### Retirement and restoration (DC-8)

- `retireCollection(db, actor, { collectionId, operationId })` and `restoreCollection(...)`: root `FOR UPDATE`, Owner check, ordinary only. Each writes a receipt (DC-30).
- Retiring a retired collection, or restoring an active one, returns `unchanged`. **Requirements gap:** DC-8 does not say this. I propose amending DC-8 the way DC-3 reports "already held".
- `is_public`, grants and editions are not touched (DC-8: restore brings visibility back unchanged). DC-9 already refuses every other path while retired.
- Migration: extend the `collection_operation` action and result-kind CHECK lists. No new column.

### Public current head (DC-10–12, DC-49, DC-65)

- `setPublicVisibility(db, actor, { collectionId, visible, expectedEdition, operationId })`: root `FOR UPDATE`, Owner, active, ordinary. Enabling with an `expectedEdition` that is not current returns `conflict` (DC-10). Receipted.
- **One read gate.** `authorizeRead` takes `Actor | null`. A member reads as today. Anyone else passes only if the root is ordinary, active and public, and the named edition is the current one. The root is read `FOR SHARE`, so a concurrent withdrawal or retirement either precedes the read or waits for it (DC-12). The ordinary entry points accept `Actor | null` and an exported `ordinaryReadAuthorize(reader, ref)` gives search, grep and the filesystem view the same gate (DC-11).
- Catalogue scope `public` lists active public collections, with a partial index `where is_public and retired_at is null` (DC-49).
- `requireAdoptableEdition` admits an authenticated non-member for the current edition of a public collection; a stale edition returns `conflict` (DC-65).
- Migration: CHECK lists and the partial index.

### Snapshot copy (DC-13–15)

- `copyCollection(db, actor, { source: EditionRef, operationId })`: one transaction. The source root is locked `FOR SHARE`, then the read gate above is rechecked with an authenticated actor. The destination is created in the root's existing creation namespace (creator and operation id unique), so a repeat returns the same copy (DC-30).
- The destination gets a private root with the actor as Owner and genesis edition 0, titled with the source edition's title. Edition 1 holds every source document, with new document ids, new version ids and the same paths, titles, media types, labels and body digests.
- **Content is copied in SQL, not decoded.** An `INSERT … SELECT` over a recursive CTE copies the delta-chain closure of the needed digests (depth ≤ 32) into the new collection, plus their derived search rows. Bodies stay verified at read (DC-76). No text passes through Node, so the cost is row copying under one transaction.
- Provenance: two nullable columns on `document_collection`, `copied_from_collection_id` and `copied_from_edition`. A both-or-neither CHECK and an FK to `collection_edition` (restrict) enforce them. Only the copy's members read them; they grant nothing on the source (DC-14).
- **Requirements gap: no bound.** The Bounds section has no copy limit, and LIB E1 explicitly claims no large-copy guarantee. I propose a new **DC-93: a copy holds at most 5,000 documents; a larger source returns `too-large` before any effect**. 5,000 is the existing exclusion-set limit; the value is adjustable policy.

### Story fork (DC-36–38)

- **Identity must become collection-scoped.** DC-36 requires the fork to keep document ids and version ids, but `collection_document.id` is a global primary key and `version_id` is globally unique. The change is: primary key `(collection_id, id)` and unique `(collection_id, version_id)`, plus an audit of every lookup by a bare id. In Collections they are all scoped by `collectionId`. Story Play stores ids next to its story scope, and Story Play and Stories also read Collections tables directly (DC-71 handoff), so those reads must be audited too. This changes a persisted identity contract.
- **Mechanism (recommended): copy-on-fork.** Copy the root as managed under the consumer's scope. Then copy editions 0..E with their receipts, the versions with `from_edition ≤ E` (reopening any interval that ended after E), and the content closure, all with the same ids. DC-37 isolation then holds by construction, and no read path changes. The cost is proportional to the history up to E, so it needs a bound like DC-93.
- **Alternative: a parent pointer.** The fork reads the source's rows for editions ≤ E. No copying, but every read, history, search, grep and indexing path must union two collections, which spreads complexity through the package. Rejected.

## Decisions (owner, 2026-12-10: all as recommended)

- **D1 Build order.**
  - Recommended: build retirement now; it is self-contained, the read side is already built, and it needs only a CHECK-list migration.
  - Build public reading, copy and fork with the product issue that exposes each one: public reading, the Library's copy flow, and the story fork.
  - Every requirement stays, marked `(not built)`. This defers construction; nothing is removed.
  - Reasons:
    - Each of the three depends on a product decision the package cannot settle: whether signed-out visitors read public collections; rights and attribution for copies; and what else a story fork carries.
    - Each adds persisted state or a trust boundary that no route, test or journey would exercise yet.
  - Alternative: build all of part 2 now in the package, with no HTTP exposure, and keep only the fork deferred.
- **D2 DC-8 `unchanged` result:** amend DC-8 as above. Recommended.
- **D3 DC-93 copy bound:** add it at 5,000 documents when copy is built. Recommended.
- **D4 Fork identity:** when the fork is built, make document and version identity collection-scoped and fork by copying. Recommended.
