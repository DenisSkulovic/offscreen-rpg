# Document Collections requirements

Component requirements of `@offscreen/document-collections`, ID prefix `DC`. **Owns:** versioned collections of text documents: stable document identities, immutable versions and multi-document editions, named collaboration, public reading, retirement, copies and story forks, managed publication inside a consumer's transaction, frozen adoption, and bounded exact reads, search, grep and a read-only filesystem view for agent tools. **Does not own:** text encoding and decode admission ([Text Versioning](../../foundation/text-versioning/CONTRACT.md)), connections and transactions ([`@offscreen/db`](../../foundation/db/REQUIREMENTS.md)), stories, disclosure classes, working files and agent execution ([Story Play](../../domain/story-play/REQUIREMENTS.md), [Stories](../../domain/stories/REQUIREMENTS.md)), HTTP and UI (the apps and web packages). The source map, development notes and known gaps are in the [README](README.md).

## Purpose

A generic, transport-independent store of versioned document collections. It holds every story's Library ([library and workbench](../../../docs/product/storyteller/library-and-workbench.md#the-library)) and the ordinary collections that people create, share, publish and copy, from which stories adopt reference material. Consumers: `@offscreen/stories` (managed creation, adoption), `@offscreen/story-play` (managed publication, exact reads, search, grep, history, the agent filesystem view), the API collections module (catalogue and reads), `@offscreen/stories-web` (`./schemas`) and `tools/db-migrations` (`./db`).

The ordinary collection capabilities (collaboration, public current head, retirement, copy, adoption) are the owner-ratified Library design of 2026-12-05 ([LIB-D01 E2 §1](https://github.com/DenisSkulovic/offscreen-rpg/blob/f8aa9f260dbce89411d5ec7202067e48b6a70f1b/work/archive/2026-12/other/2026-12-10--domain-capabilities/document-collections/E2-CONSOLIDATED.md#1-product-responsibilities-unchanged), [E1 §2 and §4](https://github.com/DenisSkulovic/offscreen-rpg/blob/f8aa9f260dbce89411d5ec7202067e48b6a70f1b/work/archive/2026-12/other/2026-12-10--domain-capabilities/document-collections/E1-CANDIDATE.md#2-live-collaboration-candidate)), reconfirmed by the owner on 2026-12-10: called "LIB" below.

## Required behavior

Every operation returns a business refusal as a typed result (`not-available`, `forbidden`, `retired`, `conflict`, `invalid-input` and the like) and throws only for infrastructure, integrity and programming failures, and for grep's input refusals (DC-55, DC-58), which it throws as a refusal error naming the rule. A refusal has no effect.

**Ordinary collections.** Constrained by LIB.

- **DC-1** When an actor creates a collection with a title and an operation id, a private ordinary collection exists with a server-assigned id, a genesis edition 0 carrying the title, and the actor as its only member, an Owner.
- **DC-2** If the title is empty, longer than 200 characters or contains NUL, or the operation id is not a UUID, creation returns `invalid-input` and creates nothing.

**Named collaboration.** Constrained by LIB and [authorization](../../../docs/system/identity-and-access.md#authorization).

- **DC-3** An Owner gives an account the Owner, Editor or Reader role on the whole collection, or changes its role: the result says whether the membership was added, changed or already held that role.
- **DC-4** An Owner revokes an account's membership: the result says whether it was revoked or there was none.
- **DC-5** Every member reads every retained edition of the collection; Owners and Editors change its content; only Owners change membership, visibility and lifecycle.
- **DC-6** If a non-Owner member changes membership, or a Reader edits content, the operation returns `forbidden` and changes nothing.
- **DC-7** If demoting or revoking an Owner would leave the collection without an Owner, the operation returns `last-owner` and changes nothing.

**Retirement.** Constrained by LIB (reversible retirement, not erasure).

- **DC-8** An Owner retires an active ordinary collection and restores a retired one; restoration brings it back with its editions, members and visibility unchanged. Retiring a retired collection, or restoring an active one, returns `unchanged`. A member who is not an Owner gets `forbidden`.
- **DC-9** While a collection is retired, its Owners read every retained edition; edits and membership changes return `retired`; other members' reads and every new adoption, copy and public read return `not-available`; it leaves the catalogue. Nothing is deleted.

**Public current head.** Constrained by LIB.

- **DC-10** An Owner makes an active ordinary collection publicly readable, naming the edition they are looking at; if a newer edition exists, the change returns `conflict` and the collection stays private. An Owner withdraws public reading. `(not built)`
- **DC-11** While an active ordinary collection is public, any reader may read, list, search and grep its current edition; every other edition stays `not-available` to a reader who is not a member. A public reader never edits. `(not built)`
- **DC-12** Withdrawing public reading refuses later public reads, adoptions and copies; it changes no committed adoption or copy. `(not built)`

**Copy.** Constrained by LIB (independent copy) and the owner decision of 2026-12-10 (snapshot copy).

- **DC-13** An actor who may currently read an exact edition of an active ordinary collection (a member any retained edition, an authenticated public reader the current edition) copies it: a new private ordinary collection exists whose first edition holds exactly that edition's documents (paths, titles, media types, labels and text), under new collection and document identities, with the actor as its only Owner. `(not built)`
- **DC-14** A copy carries no source history, members, visibility or manager state. It records its source collection and edition, readable only by the copy's members, and that record grants nothing on the source. `(not built)`
- **DC-15** A copy commits whole or not at all. If the source is missing, private to the actor, retired or managed, or a public reader names an edition that is no longer current, it returns `not-available` or `conflict` and creates nothing. `(not built)`

**Documents and editions.** Constrained by LIB, [what the Library holds](../../../docs/product/storyteller/library-and-workbench.md#the-library) and [current truth and history](../../../docs/product/storyteller/memory-and-research.md#current-truth-and-history).

- **DC-16** A document's identity is assigned by the server when it is created and is independent of its path: a renamed document keeps its identity, a document created at a path another document used before gets a new one, and no document moves between collections.
- **DC-17** If a path is not NFC or not well-formed, is empty or too long, has an empty, `.` or `..` segment, a leading or trailing slash, a backslash, colon or control character, or too many segments, the change returns `invalid-input`; a path is never normalized, decoded or truncated.
- **DC-18** If the live paths after a batch would hold a duplicate, or a path that is also the folder of another (`a` and `a/b`), the batch returns `path-conflict` and commits nothing. The final set is judged, so a swap of two paths in one batch succeeds.
- **DC-103** A consumer can learn, without committing and without a database, whether one path meets DC-17 and the path limits of DC-86, and if not the first rule it breaks; and can read the path and title limits of DC-86, also in a browser. The answer and the limits are the ones a change is held to.
- **DC-19** A document body is well-formed Unicode text without NUL, and reads back exactly as written, including a byte order mark, CRLF line ends and the final newline. If a body is ill-formed or contains NUL, the change returns `invalid-input`.
- **DC-20** An edit is one batch of typed changes (create, update, rename, remove, restore) that commits as the collection's next edition or not at all. Its result names the edition and each document version it opened (document id, version id, path) and each document it removed.
- **DC-21** Each change to an existing document names its expected current version. If that is not the document's current version, the batch returns `conflict` naming the document and commits nothing.
- **DC-22** A batch names its exact base edition, except a single update, rename or remove of one existing document. If the base is not the current edition, the batch returns `conflict`; if a required base is missing, it returns `invalid-input`. Either way nothing commits.
- **DC-23** A single update, rename or remove that names no base conflicts only on its own document: two such edits of different documents both commit.
- **DC-24** Every change to a document's body, path, title, media type or labels gives it a new version identity. A body changed from A to B and back to A has a third version, and a write still expecting the first fails.
- **DC-25** Remove ends a document's current version without erasing its text; earlier editions still hold it.
- **DC-26** Restore reopens a removed document's last retained version, or a named one, as a new version at its old path or an explicit destination. If the document is not removed or the version is unknown, the batch returns `conflict`; a path collision returns `path-conflict`.
- **DC-27** If two changes in one batch name the same document, or the batch has no changes, it returns `invalid-input`.
- **DC-28** A batch whose every change leaves its document unchanged, and whose title (if given) equals the current one, returns `no-op`: no edition is created and the operation id is spent on that outcome. A title change alone creates an edition.
- **DC-29** A member reads a collection's current edition number and title.

**Operation identity.** Constrained by [command identity](../../../docs/system/data-integrity.md#required-behavior).

- **DC-30** Every write carries an operation id. Repeating it with the same input returns the original outcome and has no new effect: a committed edition reads back identically, even when the base it named is no longer current. A different input under the same id returns `operation-conflict` and changes nothing.
- **DC-31** A repeat resolves for the actor who wrote the receipt while that actor is still a member, after a demotion or retirement too; a repeat by a former member returns `not-available`.

**Managed collections.** Constrained by [publication](../../../docs/product/storyteller/library-and-workbench.md#publication) and [commits](../../../docs/system/data-integrity.md#invariants).

- **DC-32** A trusted consumer creates a managed collection inside its own transaction, bound to an immutable manager scope, with a genesis edition and no members. The collection commits or rolls back with the consumer's transaction, and repeating the operation id returns the same collection.
- **DC-33** A managed candidate is validated against a mandatory exact base without database access; an invalid candidate returns `invalid-input`.
- **DC-34** A managed candidate commits inside the consumer's transaction as the collection's next edition, so it commits or rolls back with the consumer's own state. If its base is not the current edition, it returns `conflict`; if the scope does not match the collection's, `not-available`. An empty candidate is an intentional checkpoint and creates an edition.
- **DC-35** Every ordinary operation (edit, membership, visibility, retirement, ordinary read, adoption, copy) on a managed collection returns `not-available`.
- **DC-98** A trusted consumer reads a managed collection's current edition number, title and creation time inside its own transaction, naming the manager scope it holds. A scope that is not the collection's, a collection that is not managed and a missing collection return `not-available`. This is the only read of a managed collection that is not an exact-edition read (DC-35, DC-47).

**Story forks.** Constrained by [forks](../../../docs/product/story/continuity-and-history.md#forks), [nothing crosses a fork](../../../docs/product/storyteller/memory-and-research.md#forks), [data integrity: forks](../../../docs/system/data-integrity.md#required-behavior) and the owner decision of 2026-12-10 (identity and history kept).

- **DC-36** A trusted consumer creates, inside its own transaction, a managed collection forked from an exact edition of another managed collection, under its own manager scope. Up to and including that edition, the fork's documents, versions and editions read exactly as in the source, with the same document identities, version identities and edition numbers; nothing later in the source is part of the fork. `(not built)`
- **DC-37** After a fork, a new edition of either collection never appears in the other's reads, history, search or grep. `(not built)`
- **DC-38** A fork commits whole with the consumer's transaction or not at all; a missing source edition returns `not-available` and creates nothing; repeating the operation id returns the same fork. `(not built)`

**Exact reads.** Constrained by LIB and [current truth and history](../../../docs/product/storyteller/memory-and-research.md#current-truth-and-history).

- **DC-39** Every read names an exact collection and edition. If that edition does not exist, the read returns `not-available`; a read never falls back to another edition.
- **DC-40** Listing returns the documents live at the edition in bytewise path order, a page at a time, with a continuation that resumes after the last path. Where the continuation is opaque (previews), an invalid one returns `invalid-cursor`.
- **DC-41** A document is read whole or as a UTF-16 range `[start, end)`; a range without an end runs to the end of the document. An explicit end is exact; a range out of bounds or splitting a surrogate pair returns `invalid-range`.
- **DC-92** A preview read returns at most one window: without an end it stops at the window limit on a character boundary and returns the offset to continue from.
- **DC-42** A document's history lists the versions that began at or before the named edition, newest first, a page at a time; nothing later is listed. A document that is not in the collection returns `not-available`.
- **DC-43** The changes of an edition list the documents whose version ended, began or was replaced at it, against the previous edition, with document ids, version ids and paths, a page at a time in document-id order.
- **DC-44** Given exact (document, version) pairs, the metadata read returns the title and labels of each pair live at the named edition, with the version it resolved; any other pair is absent from the result. Nothing outside that edition is read.
- **DC-45** Every document, version and hit a read returns carries its document id and version id; it comes from the edition the read named.
- **DC-99** A document's history by exact edition (DC-42, DC-47) runs inside the caller's transaction when it is given one, and each version it lists carries its document id and version id (DC-45).
- **DC-100** A consumer-authorized listing at an exact edition (DC-40, DC-47) accepts the exclusion set of DC-58 and applies it before paging: an excluded document is not returned, not counted toward the page limit and never the continuation's last path. A set beyond DC-88's limit or holding a non-UUID is refused as `invalid-query` before reading, never truncated.
- **DC-102** A consumer-authorized listing at an exact edition (DC-40, DC-47) can be narrowed to the documents whose path starts with a given prefix (matched literally), or to the one document at an exact path, a page at a time in path order. A path with no live document at the edition lists nothing.
- **DC-46** An ordinary read is admitted for a current member, for an Owner of a retired collection (DC-9), and for a public reader of the current edition (DC-11); every other reader gets `not-available`.

**Consumer-authorized reads.** Constrained by [adopted sources](../../../docs/system/identity-and-access.md#adopted-sources).

- **DC-47** A consumer reads an exact edition of an ordinary or managed collection (list, read, history, edition changes, metadata, search, grep, filesystem view) inside a transaction in which its own authorization runs first, before any collection row is read or counted. These reads never consult the source's members, visibility or retirement. If the authorization throws, nothing is read and the error reaches the caller. The consumer's listing also gives each document's text digest, so that a consumer can compare texts without reading them; the listing for members does not.

**Catalogue.** Constrained by LIB.

- **DC-48** The catalogue lists, for the actor, the active ordinary collections it can adopt now: `mine` (Owner) or `shared` (Editor or Reader), each with its current edition and title, filtered by a title substring, ordered by title then id, a page at a time with a continuation bound to the actor, scope and filter. An invalid filter returns `invalid-query`, an invalid or foreign continuation `invalid-cursor`.
- **DC-49** The catalogue lists active public collections for discovery. `(not built)`

**Search.** Constrained by [working from the story's sources](../../../docs/product/storyteller/memory-and-research.md#working-from-the-storys-sources).

- **DC-50** Content search ranks the documents live at an exact edition by lexical relevance to a query, ordered by score, then path, then document id, a page at a time with a continuation bound to the edition, mode and query. Each hit carries its score and the 1-based line of its best match, when one is found.
- **DC-51** Metadata search returns the documents live at an exact edition whose path, title or a label contains the query, case-sensitively, in path then document-id order.
- **DC-52** Search answers for every retained edition with the same result contract, whether or not that edition's text is indexed.
- **DC-53** If a query is empty, too long, contains NUL or has no positive term, search returns `invalid-query`; an invalid or foreign continuation returns `invalid-cursor`.

**Grep.** Constrained by [working from the story's sources](../../../docs/product/storyteller/memory-and-research.md#working-from-the-storys-sources) and [untrusted input](../../../docs/system/security-boundaries.md).

- **DC-54** Grep finds a literal or regular expression in the documents live at an exact edition, under an optional path, in path then document-id order. Each match names its document id and path, its 1-based line and its 0-based UTF-16 column within that line, with the requested context lines, within the caller's per-document and total match limits.
- **DC-55** If a pattern is longer than its limit or outside the accepted dialect, grep refuses it before reading any document.
- **DC-56** Matching runs off the calling thread and is bounded in time, so a pathological pattern cannot block the process; a body the matcher cannot finish within its bound ends the grep as `incomplete`.
- **DC-57** If the named edition does not exist, grep returns `not-available`, as search does.

**Working overlay.** Constrained by Story Play's [writing execution](../../domain/story-play/REQUIREMENTS.md#the-storytellers-step), which merges its private working files into search and grep results.

- **DC-58** Search, grep and history accept a set of document ids to exclude before ranking, limits and counting. If the set holds more than its limit or an id that is not a UUID, the operation is refused before reading (search and history return `invalid-query`); a set is never dropped or applied in part.
- **DC-59** A consumer ranks its own working texts with the same scoring as content search, receiving each text's score and best-match line, so working and committed results merge into one deterministic order.

**Filesystem view for agent tools.** Constrained by LIB E2 §4 (agents use the agent framework's native file tools over this view).

- **DC-60** The filesystem view of an exact edition implements the agent framework's workspace filesystem contract read-only: read a file whole or in a range, list a directory, test existence and read file and directory information. Directories are derived from document paths.
- **DC-61** Every write through the view fails with a permission error and changes nothing. The view never produces or resolves a host path; a path that is not a valid document path is not found.
- **DC-62** The view reports the document id of each body a read returns, taken from the same authorized read.

**Adoption.** Constrained by [adopted sources](../../../docs/system/identity-and-access.md#adopted-sources) and [beginning a story](../../../docs/product/story/configuration.md#beginning-a-story).

- **DC-63** Adoption admission runs inside the consumer's transaction. For an actor with a current role on an active ordinary collection and an existing exact edition, it returns that collection and edition for the consumer to persist in the same transaction.
- **DC-101** A consumer may adopt a collection's current edition without naming it: admission reads the current edition under the same source root lock as DC-63 and returns that pin, so a publication racing the admission is either the edition adopted or follows the consumer's commit. Admission (DC-63 and this one) also returns the title of the adopted edition. A consumer never reads this package's tables to learn the current edition or a title.
- **DC-64** If the collection is missing, private to the actor, retired or managed, or the edition does not exist, admission returns `not-available` and records nothing.
- **DC-65** An authenticated public reader may adopt the current edition of a public collection; if that edition is no longer current, admission returns `conflict` so the reader selects again, never a newer edition. `(not built)`

**Erasure and withdrawal.** Constrained by [erasure](../../../docs/system/privacy-and-data-lifecycle.md#erasure).

- **DC-66** Erasure of a document version's content is distinct from removal and retirement. Afterwards every read of that version, and of every edition holding it, reports it as erased, substitutes nothing, and no search or grep returns its text. `(not built)`
  - **Reach.** It reaches every version and document of the collection whose body is identical, because each of them would otherwise return that text. Copies in other collections are other scopes, and whether a withdrawal reaches them is the open question below.
  - **Survivors.** Every other version stays readable byte for byte, including one whose stored body was a delta against the erased body.
  - **Failure.** An erasure that cannot complete, including on exhausted decoding capacity, changes nothing and can be repeated.
  - **Derived data.** The erased text's search text and chunks are removed in the same transaction.

> **Needs clarification:** who may invoke erasure and a security or legal withdrawal, and whether a withdrawal reaches committed adoptions, waits on the participant data lifecycle decision ([privacy and data lifecycle](../../../docs/system/privacy-and-data-lifecycle.md)); until then no caller may invoke either.

**Public surface.** The declared exports of `package.json`; a runtime name not listed here is not exported.

- **DC-95** `@offscreen/document-collections` exports at runtime exactly `MAX_BATCH_BYTES`, `MAX_BATCH_CHANGES`, `MAX_WORKING_BODIES`, `adoptCurrentEdition`, `applyBatch`, `boundedMatch`, `commitManagedEdition`, `createCollection`, `createManagedCollection`, `decodePathCursor`, `documentHistory`, `editDocument`, `editionFilesystem`, `encodePathCursor`, `getCurrentEdition`, `getManagedEdition`, `grepEdition`, `listCollections`, `listDocumentHistory`, `listDocuments`, `listDocumentsAt`, `listDocumentsByPathAt`, `pathSetCollision`, `pathViolation`, `prepareManagedEdition`, `previewDocument`, `previewDocuments`, `rankWorkingBodies`, `rankingPrefix`, `readDocument`, `readDocumentAt`, `readEditionChanges`, `readVersionMetadata`, `requireAdoptableEdition`, `restoreCollection`, `retireCollection`, `revokeGrant`, `searchDocuments`, `searchDocumentsAt`, `setGrantRole` and `windowUtf16`.
- **DC-96** `@offscreen/document-collections/schemas` exports at runtime exactly `DOCUMENT_LIMITS`, `collectionDocumentPageSchema`, `collectionDocumentSchema`, `collectionPageSchema`, `collectionsQuerySchema`, `documentRangeQuerySchema`, `documentSummarySchema`, `documentsQuerySchema` and `editionParamSchema`.
- **DC-97** `@offscreen/document-collections/db` exports at runtime exactly the tables `collectionDocument`, `collectionDocumentVersion`, `collectionEdition`, `collectionGrant`, `collectionIndexedEdition`, `collectionOperation`, `collectionSearchChunk`, `collectionSearchText` and `documentCollection`, and the constants `COLLECTION_MODES`, `GRANT_ROLES`, `INDEXED_EDITION_MODES`, `MAX_BODY_BYTES`, `OPERATION_ACTIONS` and `OPERATION_RESULT_KINDS`.

## Owned data

The interface specification is the schema module [`src/db/tables.ts`](src/db/tables.ts) and the migrations of [`tools/db-migrations`](../../../tools/db-migrations/README.md).

- **DC-67** Document Collections is the only writer of collections, editions, documents, document versions, memberships and operation receipts, and the only unit that writes or erases its collections' content, which [Text Versioning's store](../../foundation/text-versioning/CONTRACT.md#stored-texts) keeps with the collection as its scope. A document version holds its body by stored-text id, and an identical body already live in the collection is reused, never stored twice. Search text and chunks are a derived index of committed content and rebuildable, keyed by the body's stored-text id within the same collection. Search and grep select and rank their candidates by it; it is never consulted for a document's existence in reads, for authorization or for provenance, and text is returned from it only when it hashes to the body's digest (DC-76).
- **DC-68** Edition numbers of a collection are consecutive from 0. A committed edition, document version and content body never change; a version's end is set once. Only erasure (DC-66) removes content.
- **DC-69** At every edition, each live path and each document has at most one live version, and every version's body is a stored text of the same collection, which the database enforces.
- **DC-70** Collections, editions, documents, versions and content are kept for the collection's lifetime; nothing is deleted except by erasure ([privacy and data lifecycle](../../../docs/system/privacy-and-data-lifecycle.md)). The application runtime cannot delete content or change it except by erasure ([TV-37](../../foundation/text-versioning/CONTRACT.md#owned-data), [TV-38](../../foundation/text-versioning/CONTRACT.md#owned-data)). (inspection)
- **DC-71** Another unit may hold a foreign key to a collection and to an exact edition; every other read and every write goes through this package's operations. (inspection)
- **DC-72** An operation receipt records the actor, action, input digest and outcome, never a body. (inspection)

## Invariants

- **DC-73** **Authorization.** Every operation is admitted in exactly one form, checked inside its own transaction: a current named role on an active ordinary collection; the public current edition (DC-11); retired-Owner inspection (DC-9); a trusted manager context matching the collection's immutable scope, never a membership; or a consumer's own authorization (DC-47). A missing collection and one the actor may not access give the same answer, `not-available`. A path, id, edition, cursor or mount grants nothing.
- **DC-74** A membership or visibility change applies to every operation admitted after it commits; an operation already admitted may complete. It never changes a committed adoption or copy.
- **DC-75** Concurrent writes to one collection behave as if serial: no committed change is lost or overwritten, and a write whose expected version or base is stale is refused. The last-owner rule (DC-7) holds under concurrent demotions and revocations.
- **DC-76** Every read verifies the digest of every body it returns. A body the store reports missing or corrupt fails the operation with an integrity error and returns no text; it is never reported as `not-available` or replaced.
- **DC-94** A content read follows every delta chain the collection has written ([TV-32](../../foundation/text-versioning/CONTRACT.md#stored-texts)); a longer chain is malformed and fails as DC-76 states.
- **DC-77** Search, grep and each filesystem read see one consistent snapshot of the edition.
- **DC-78** A search or grep that cannot examine its whole scope within its bounds returns `incomplete`; it never presents partial coverage as complete. What it returns is authorized, carries correct provenance and keeps the promised order and continuation. A page size or match limit the caller chose is not incompleteness.
- **DC-79** A committed adoption keeps reading its exact edition after every later edit, membership change, visibility change and retirement of the source, and is never moved to another edition. A retirement or revocation either precedes an adoption's admission or follows the consumer's commit.
- **DC-80** A write is reported only after it commits, and a committed edition survives process and database restarts. A caller unsure whether a write committed repeats the operation id with the same input and receives the committed outcome or a first execution, never a second edition.
- **DC-81** When decoding capacity is exhausted, the operation fails with Text Versioning's busy error and leaves nothing changed ([decode admission](../../foundation/text-versioning/CONTRACT.md#required-behavior)).
- **DC-82** No network, object storage or other outside call happens inside a write transaction. (inspection)
- **DC-83** Refusals and errors name fields, rules and identifiers, never document text.

## Bounds

Every limit is enforced: a request beyond it is refused before any effect, or a retrieval ends `incomplete`; nothing is silently truncated. The values are policy in the named constants, adjustable with evidence.

- **DC-84** **Limit:** a document body is at most `MAX_BODY_BYTES` (8 MiB of UTF-8) ([`src/db/tables.ts`](src/db/tables.ts)).
- **DC-85** **Limit:** a batch, ordinary or managed, holds at most `MAX_BATCH_CHANGES` (256) changes and `MAX_BATCH_BYTES` (8 MiB) of bodies ([`src/documents/changes.ts`](src/documents/changes.ts)).
- **DC-86** **Limit:** a path is at most 320 UTF-16 units, 1,024 UTF-8 bytes and 16 segments; a title at most 200 characters, a media type 255, at most 32 labels of 64 characters ([`src/schemas/limits.ts`](src/schemas/limits.ts), [`src/documents/changes.ts`](src/documents/changes.ts)).
- **DC-87** **Limit:** a preview read returns at most `MAX_WINDOW_UNITS` (32 Ki UTF-16 units) ([`src/editions/range.ts`](src/editions/range.ts)); a page of the catalogue, documents, history or edition changes holds at most 100 items.
- **DC-88** **Limit:** a search query and a grep pattern are at most 1,000 characters, a catalogue title filter 200 UTF-16 units; an exclusion set at most `MAX_MASKED_DOCUMENTS` (5,000) ids ([`src/search/mask.ts`](src/search/mask.ts)).
- **DC-89** **Limit:** one ranked search runs within its statement budget (`DEFAULT_SEARCH_TIMEOUT_MS`, 10 s), and ranks at most `MAX_WORKING_BODIES` (500) bodies and `MAX_WORKING_TOTAL_BYTES` (64 MiB) of unindexed or working text ([`src/search/search.ts`](src/search/search.ts)).
- **DC-90** **Limit:** one grep examines at most `MAX_SCAN_BYTES` (64 MiB) of bodies and ends by the caller's deadline ([`src/search/grep.ts`](src/search/grep.ts)).
- **DC-93** **Limit:** a copy holds at most `MAX_COPY_DOCUMENTS` (5,000) documents; a larger source edition returns `too-large` and creates nothing. `(not built)`
- **Policy:** an adopted edition whose unindexed text is within 64 MiB and 500 bodies is indexed at admission; a larger one is searched on demand under DC-89 (`requireAdoptableEdition` in [`src/adoption/`](src/adoption/require-adoptable-edition.ts)).

> **Needs clarification:** latency, capacity and lock-hold objectives for search, grep, edits and adoption. None is selected or measured; the owner selects them with a stated workload ([performance and capacity](../../../docs/system/performance-and-capacity.md)).

## Best effort

- **DC-91** Ranking quality. Content search orders by lexical relevance deterministically, but no relevance level is promised: a phrase that crosses the ranking unit may not rank, while grep still finds it. Semantic or hybrid retrieval is not offered.

## Not required

- Text encoding, delta chains, decode admission and the storage of bodies: [Text Versioning](../../foundation/text-versioning/CONTRACT.md). `Db`, `Tx` and transactions: [`@offscreen/db`](../../foundation/db/REQUIREMENTS.md).
- Story semantics, disclosure and spoiler classes, the Storyteller's private working files and drafts, deciding when to fork, agent execution, context assembly and money: [Story Play](../../domain/story-play/REQUIREMENTS.md), [Stories](../../domain/stories/REQUIREMENTS.md), Agents and Usage.
- Writable agent access: agents write only to Story Play's private working files, which reach a collection only through managed publication.
- HTTP routes, payloads and UI: the apps and web packages. A product route for ordinary writes is the API's.
- Per-document or per-folder access, group, domain or link grants, staff bypass, nested collections, empty folders, branching and merging, upstream sync, Git-backed storage, a separate search service, semantic retrieval and text diffs between versions.
- Backup, restore and recovery points: [durability and recovery](../../../docs/system/durability-and-recovery.md).
- Account closure and last-Owner recovery, invitations and moderation: undecided product lifecycle.
