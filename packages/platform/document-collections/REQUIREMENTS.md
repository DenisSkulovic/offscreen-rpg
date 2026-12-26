# packages/platform/document-collections requirements

- **ID prefix:** `DC`
- **Kind:** server package
- **Owns:** versioned collections of text documents: stable identities, immutable versions and editions, collaboration, public reading, retirement, copies and forks, managed publication, frozen adoption, and bounded reads, search, grep and a read-only filesystem view for agent tools.
- **Does not own:** text encoding and stored bodies ([Text Versioning](../../foundation/text-versioning/REQUIREMENTS.md)), connections and transactions ([db](../../foundation/db/REQUIREMENTS.md)), stories, disclosure, working files and agent execution ([Story Play](../../domain/story-play/REQUIREMENTS.md), [Stories](../../domain/stories/REQUIREMENTS.md)), HTTP and UI (the apps and web packages).

## Purpose

A generic store of versioned document collections, independent of any transport.
It holds every story's [Library](../../../docs/product/storyteller/library-and-workbench.md#the-library) and the ordinary collections that people create, share, publish and copy, from which stories adopt reference material.
Consumers: `@offscreen/stories` (managed creation, adoption), `@offscreen/story-play` (publication, exact reads, search, grep, the filesystem view), the API (catalogue and member reads), `@offscreen/stories-web` (`./schemas`), `tools/db-migrations` (`./db`).

## Interface

### Offers

| Name                                                                                                         | Kind      | Statements                                                   |
| ------------------------------------------------------------------------------------------------------------ | --------- | ------------------------------------------------------------ |
| `createDocumentCollectionServices`, `DocumentCollectionServices`                                             | function  | DC-125                                                       |
| `collections`: `createCollection`, `setRole`, `revokeRole`, `retireCollection`, `restoreCollection`          | methods   | DC-1 to DC-9, DC-104 to DC-107                               |
| `catalogue.listCollections`                                                                                  | method    | DC-48, DC-113                                                |
| `writing`: `applyBatch`, `editDocument`                                                                      | methods   | DC-16 to DC-28, DC-108, DC-127 to DC-131                     |
| `managed`: `createCollection`, `commitEdition`, `readCurrentEdition`; `prepareManagedEdition`                | methods   | DC-32 to DC-38, DC-98, DC-111                                |
| `adoption`: `requireAdoptableEdition`, `adoptCurrentEdition`                                                 | methods   | DC-63 to DC-65, DC-101, DC-121                               |
| `reading`: `readDocumentAt`, `listDocumentsAt`, `listDocumentsByPathAt`                                      | methods   | DC-39 to DC-41, DC-47, DC-100, DC-102                        |
| `reading`: `readDocumentHistory`, `readEditionChanges`, `readVersionMetadata`                                | methods   | DC-42 to DC-45, DC-47, DC-99                                 |
| `members`: `readCurrentEdition`, `listDocuments`, `readDocument`, `listDocumentHistory`, the two previews    | methods   | DC-29, DC-40 to DC-42, DC-46, DC-92                          |
| `search`: `searchDocuments`, `searchDocumentsAt`, `rankWorkingBodies`; `rankingPrefix`, `MAX_WORKING_BODIES` | methods   | DC-50 to DC-53, DC-58, DC-59, DC-114, DC-115, DC-157, DC-158 |
| `grep`: `grepEdition`, `boundedMatch`                                                                        | methods   | DC-54 to DC-58, DC-118                                       |
| `mountEdition`: a read-only filesystem over one edition                                                      | function  | DC-60 to DC-62, DC-119, DC-120                               |
| `pathViolation`, `pathSetCollision`, `MAX_BATCH_CHANGES`, `MAX_BATCH_BYTES`                                  | functions | DC-85, DC-103                                                |
| `windowUtf16`, `encodePathCursor`, `decodePathCursor`                                                        | functions | DC-40, DC-92                                                 |
| `./schemas`: the request and response shapes of the collection routes, `DOCUMENT_LIMITS`                     | schemas   | DC-86, DC-96                                                 |
| `./db`: the nine tables and their value lists                                                                | tables    | DC-71, DC-97                                                 |

### Errors

Every refusal changes nothing (DC-122).

| Error                                              | Means                                                              | What changed                              | Statements                  |
| -------------------------------------------------- | ------------------------------------------------------------------ | ----------------------------------------- | --------------------------- |
| `not_available`                                    | It is missing, or the caller may not know that it exists           | Nothing                                   | DC-31, DC-35, DC-39, DC-46  |
| `forbidden`                                        | The member's role does not allow it                                | Nothing                                   | DC-6, DC-8                  |
| `retired`                                          | The collection is retired                                          | Nothing                                   | DC-9                        |
| `last_owner`                                       | The collection would lose its last Owner                           | Nothing                                   | DC-7                        |
| `invalid_input` with issues                        | A field is outside its bounds                                      | Nothing                                   | DC-2, DC-17, DC-19, DC-83   |
| `conflict` with its reason                         | A base, a version or a removal is no longer as the caller believed | Nothing                                   | DC-21, DC-22, DC-26, DC-34  |
| `path_conflict` with the collision                 | Two live paths would collide                                       | Nothing                                   | DC-18                       |
| `operation_conflict`                               | The operation id belongs to another input                          | Nothing                                   | DC-105                      |
| `too_large`                                        | The edition to copy is larger than a copy may be                   | Nothing                                   | DC-93                       |
| `invalid_query`, `invalid_cursor`, `invalid_range` | A read cannot be understood                                        | Nothing                                   | DC-41, DC-53, DC-58, DC-113 |
| `invalid_bodies`                                   | The working texts to rank are outside their bounds                 | Nothing                                   | DC-89                       |
| `incomplete` beside a result                       | A bound ended the search or grep before its whole scope            | Nothing: a read                           | DC-78                       |
| `GrepMaskError`, or a grep pattern's error         | Grep refuses the pattern or the set of excluded documents          | Nothing                                   | DC-55, DC-118               |
| `BoundedMatchStopped`                              | A matcher the caller holds reached its bound                       | Nothing                                   | DC-56                       |
| Text Versioning's integrity error                  | A stored body is missing or corrupt                                | Nothing                                   | DC-76                       |
| Text Versioning's busy error                       | Decoding capacity is exhausted                                     | Nothing                                   | DC-81                       |
| The database's own error                           | A statement or the connection failed                               | Unknown when the commit's answer was lost | DC-80                       |

### Configuration

None: the package reads no setting; its database arrives with each call.

## Required behavior

### Refusals

- **DC-122** A refusal is returned as a typed result and has no effect.
- **DC-123** An operation throws only for a failure of infrastructure, integrity or programming, and for the refusals of grep and of the filesystem view.

### Ordinary collections

- **DC-1** When an actor creates a collection with a title and an operation id, a private ordinary collection exists with a server-assigned id, a first edition 0 with that title, and the actor as its only member, an Owner.
- **DC-2** If the title is empty, longer than 200 characters or contains NUL, or the operation id is not a UUID, creation returns `invalid_input`.

### Named collaboration

- **DC-3** When an Owner gives an account the Owner, Editor or Reader role on the whole collection, the result says whether the membership was added, changed or already so ([authorization](../../../docs/system/identity-and-access.md#authorization)).
- **DC-4** When an Owner revokes an account's membership, the result says whether it was revoked or there was none.
- **DC-5** Every member reads every retained edition; Owners and Editors change content; only Owners change membership, visibility and lifecycle.
- **DC-6** If a member who is not an Owner changes a membership, or a Reader edits content, the operation returns `forbidden`.
- **DC-7** If demoting or revoking an Owner would leave the collection without one, the operation returns `last_owner`.

### Retirement

- **DC-8** When an Owner retires an active ordinary collection or restores a retired one, its editions, members and visibility stay as they were; doing either again returns `unchanged`.
- **DC-107** If a member who is not an Owner retires or restores a collection, the operation returns `forbidden`.
- **DC-9** While a collection is retired, its Owners read every retained edition, and edits and membership changes return `retired`.
- **DC-104** While a collection is retired, reads by other members and every new adoption, copy and public read return `not_available`, and the catalogue leaves it out.

### Public current edition

- **DC-10** When an Owner makes an active ordinary collection publicly readable, naming the edition they see, it is public; if a newer edition exists, the change returns `conflict` and it stays private. (not built)
- **DC-11** While an active ordinary collection is public, any reader may read, list, search and grep its current edition, and nothing else of it. (not built)
- **DC-12** When an Owner withdraws public reading, later public reads, adoptions and copies are refused, and no committed adoption or copy changes. (not built)

### Copies

- **DC-13** When an actor who may read an exact edition of an active ordinary collection copies it, a private ordinary collection exists whose first edition holds exactly that edition's documents under new identities, with the actor as its only Owner. (not built)
- **DC-14** A copy carries no history, members, visibility or manager of its source, and records its source and edition for its own members; that record grants nothing on the source. (not built)
- **DC-15** If the source is missing, private to the actor, retired or managed, copying returns `not_available`; if a public reader names an edition that is no longer current, `conflict`. (not built)
- **DC-126** A copy commits whole or not at all. (not built)

### Documents and their paths

- **DC-16** A document's identity is assigned by the server and does not depend on its path: a renamed document keeps it, and a document created at a path used before gets a new one.
- **DC-127** No document moves between collections. (inspection)
- **DC-17** If a path is not in NFC or not well-formed, is empty, begins or ends with a slash, has an empty, `.` or `..` segment, or holds a backslash, a colon or a control character, the change returns `invalid_input`.
- **DC-128** A path is stored exactly as given; none is normalized, decoded or cut.
- **DC-18** If the live paths after a batch would hold a duplicate, or a path that is also the folder of another, the batch returns `path_conflict`.
  Only the final set counts, so one batch may swap two paths.
- **DC-103** `pathViolation` names the first rule of DC-17 and DC-86 that one path breaks, or none, without a database and as a change is judged.
- **DC-19** A body is well-formed Unicode text without NUL, and is read back exactly as written, with its byte order mark, line ends and final newline.
- **DC-129** If a body is ill-formed or contains NUL, the change returns `invalid_input`.

### Changing content

- **DC-20** A batch of changes (create, update, rename, remove, restore) commits as the next edition or not at all, and the result names the edition, each document version it opened and each document it removed.
- **DC-21** If a change names a version that is not its document's current one, the batch returns `conflict` and names the document.
- **DC-22** If the base edition a batch names is not the current one, the batch returns `conflict`.
- **DC-130** If a batch names no base edition and is not a single update, rename or removal without a new collection title, it returns `invalid_input`.
- **DC-23** A single update, rename or removal that names no base conflicts only on its own document: two such edits of different documents both commit.
- **DC-24** Every change of a document's body, path, title, media type or labels gives it a new version identity, also when it returns to an earlier content.
- **DC-25** When a document is removed, its current version ends; earlier editions still hold it.
- **DC-26** When a removed document is restored, its last retained version, or a named one, opens as a new version at its old path or at the given one.
- **DC-131** If the document to restore is not removed, or the named version is unknown, the batch returns `conflict`.
- **DC-27** If two changes of a batch name one document, or the batch has no change, it returns `invalid_input`.
- **DC-28** When a batch changes no document and no title, it returns `no_op`: no edition is created, and the operation id is spent on that outcome.
- **DC-108** When the changes of a batch leave every document as it was and its title is new, it creates an edition.

### Repeating an operation

- **DC-30** When an operation id arrives again with the same input, the operation returns its first outcome and has no new effect, also when the base it named is no longer current ([command identity](../../../docs/system/data-integrity.md#required-behavior)).
- **DC-105** If an operation id arrives again with a different input, the operation returns `operation_conflict`.
- **DC-31** A repeat is answered for the actor of the first call while they are a member, also after a demotion or the retirement; a former member receives `not_available`.

### Managed collections

- **DC-32** When a trusted consumer creates a managed collection, it is bound for good to the given manager scope, has a first edition and no members, and commits or rolls back with the consumer's transaction ([publication](../../../docs/product/storyteller/library-and-workbench.md#publication)).
- **DC-111** When the operation id of a managed creation arrives again, the same collection is returned.
- **DC-33** `prepareManagedEdition` checks a candidate against the exact base it must name, without a database, and returns `invalid_input` for an invalid one.
- **DC-34** When a candidate is committed inside the consumer's transaction, it becomes the next edition and commits or rolls back with it; an empty candidate creates an edition too.
- **DC-132** If the base of a candidate is not the current edition, committing returns `conflict`; if its scope is not the collection's, `not_available`.
- **DC-35** Every ordinary operation on a managed collection returns `not_available`.
- **DC-98** `managed.readCurrentEdition` returns the number, title and creation time of the current edition inside the consumer's transaction, or `not_available` when the collection is missing, not managed or of another scope.

### Story forks

- **DC-36** When a trusted consumer forks an exact edition of a managed collection inside its own transaction, the fork reads exactly as the source up to that edition, with the same document, version and edition identities, and holds nothing later ([forks](../../../docs/product/story/continuity-and-history.md#forks)). (not built)
- **DC-37** After a fork, a new edition of either collection never appears in the other's reads, history, search or grep. (not built)
- **DC-38** A fork commits whole with the consumer's transaction or not at all; a missing source edition returns `not_available`, and a repeated operation id the same fork. (not built)

### Exact reads

- **DC-39** If the edition a read names does not exist, the read returns `not_available`; it never answers from another edition.
- **DC-40** A listing returns the documents live at the edition in bytewise path order, a page at a time, with a continuation after the last path; a preview refuses an unreadable continuation with `invalid_cursor`.
- **DC-41** A document is read whole or as a UTF-16 range `[start, end)`, without an end up to the end of the document; a range out of bounds or through a surrogate pair returns `invalid_range`.
- **DC-42** A document's history lists the versions that began at or before the named edition, newest first, a page at a time.
- **DC-112** The history of a document that is not in the collection returns `not_available`.
- **DC-43** The changes of an edition list the documents whose version ended, began or was replaced at it, with both version ids and paths, a page at a time in document-id order.
- **DC-44** Given pairs of a document and a version, the metadata read returns the title and labels of each pair live at the named edition; any other pair is absent.
- **DC-45** Every document, version and hit a read returns carries its document id and version id, from the edition the read named.
- **DC-102** A consumer's listing can be narrowed to the paths that begin with a given text, taken literally, or to one exact path; a path without a live document lists nothing.

### Reads of members

- **DC-29** A member reads the number and title of the current edition.
- **DC-46** A member's read is admitted for a current member of an active collection, an Owner of a retired one and a public reader of the current edition (DC-11); everybody else receives `not_available`.
- **DC-92** A preview without an end stops at the window limit on a character boundary and returns the offset to continue from.

### Reads a consumer authorizes

- **DC-47** A consumer reads an exact edition inside a transaction in which its own authorization runs first, before any row of the collection is read ([adopted sources](../../../docs/system/identity-and-access.md#adopted-sources)).
- **DC-133** If the consumer's authorization throws, nothing is read and its error reaches the caller.
- **DC-134** A consumer's read never asks for the source's members, visibility or retirement.
- **DC-135** A consumer's listing gives the digest of each document's text; the listing for members does not.
- **DC-99** A document's history runs inside the caller's transaction when it is given one.

### Excluding documents

- **DC-58** Search, grep, history and a consumer's listing leave out a given set of document ids before ranking, limits, counting and paging ([the Storyteller's step](../../domain/story-play/REQUIREMENTS.md#the-storytellers-step)).
- **DC-136** If the set is over its limit or holds an id that is not a UUID, the read is refused before reading: with `invalid_query`, or by grep with `GrepMaskError`.
- **DC-100** An excluded document is never the last path of a continuation.

### Catalogue

- **DC-48** The catalogue lists the active ordinary collections the actor can adopt now, `mine` for an Owner and `shared` for the other roles, each with its current edition and title, filtered by a part of the title, by title then id, a page at a time.
- **DC-113** A catalogue continuation is bound to the actor, scope and filter; an unreadable or foreign one returns `invalid_cursor`, and an invalid filter `invalid_query`.
- **DC-49** The catalogue lists active public collections for discovery. (not built)

### Search

- **DC-50** A content search ranks the documents live at an exact edition by their lexical relevance to the query, by score, then path, then document id, a page at a time ([working from the sources](../../../docs/product/storyteller/memory-and-research.md#working-from-the-storys-sources)).
- **DC-114** Each hit of a content search carries its score and, where one is found, the 1-based line of its best match.
- **DC-157** Each hit of a content search carries an excerpt of at most 200 UTF-16 code units: its best line, or, where none is found, the first line with words of the piece of text that matched best.
- **DC-158** An excerpt comes from the piece of text that matched best, so of a line longer than one piece it shows the start of the part inside it.
- **DC-51** A metadata search returns the documents live at an exact edition whose path, title or a label contains the query in the same letter case, in path then document-id order.
- **DC-52** A search answers for every retained edition with the same kind of result, whether or not its text is indexed.
- **DC-53** If a query is empty, too long, contains NUL or has no positive term, the search returns `invalid_query`.
- **DC-115** A search continuation is bound to the edition, mode and query; an unreadable or foreign one returns `invalid_cursor`.
- **DC-59** `rankWorkingBodies` scores a consumer's own texts as a content search does, and returns each score, best line and excerpt, so that both merge into one order.

### Grep

- **DC-54** Grep finds a literal text or a regular expression in the documents live at an exact edition, under an optional path, in path then document-id order.
- **DC-137** Each match names its document, version and path, its 1-based line, its 0-based UTF-16 column in that line and the requested context lines, within the caller's limits for each document and in total.
- **DC-55** If a pattern is too long or outside the accepted dialect, grep refuses it before reading a document.
- **DC-56** Matching runs off the calling thread and is bounded in time, so that no pattern blocks the process; a body the matcher cannot finish ends the grep as `incomplete`.
- **DC-57** If the named edition does not exist, grep returns `not_available`.

### Filesystem view for agent tools

- **DC-60** The view of an exact edition follows the agent framework's filesystem contract: read a file whole or in part, list a directory, test existence, read file and directory information.
- **DC-119** The directories of the view are those of the document paths.
- **DC-61** Every write through the view fails with a permission error.
- **DC-120** The view neither returns nor resolves a path of the host; a path that no document could have is not found.
- **DC-62** The view reports the document id of each body a read returns, from the same authorized read.

### Adoption

- **DC-63** When an actor with a current role on an active ordinary collection adopts an existing exact edition, admission returns that collection, edition and title inside the consumer's transaction ([adopted sources](../../../docs/system/identity-and-access.md#adopted-sources)).
- **DC-101** When a consumer adopts without naming an edition, admission returns the current one: a publication that races it is either the edition adopted or follows the consumer's commit.
- **DC-64** If the collection is missing, private to the actor, retired or managed, or the edition does not exist, admission returns `not_available`.
- **DC-121** When an adopted edition has unindexed text within the ranking bounds of DC-89, admission indexes it; a larger one is searched on demand.
- **DC-65** When an authenticated public reader adopts, only the current edition is admitted; if the named one is no longer current, admission returns `conflict`. (not built)

### Erasure

- **DC-66** When a document version's content is erased, every read of that version and of every edition that holds it reports it as erased, substitutes nothing, and no search or grep returns its text ([erasure](../../../docs/system/privacy-and-data-lifecycle.md#erasure)). (not built)
- **DC-138** Erasure reaches every version and document of the collection with the identical body; whether a withdrawal reaches copies in other collections is an [open question](#open-questions). (not built)
- **DC-139** After an erasure every other version stays readable byte for byte, also one stored as a difference from the erased body. (not built)
- **DC-140** If an erasure cannot complete, it changes nothing and can be repeated. (not built)
- **DC-141** The search text of an erased body is removed in the same transaction. (not built)

### Public surface

- **DC-95** `@offscreen/document-collections` exports at runtime exactly `MAX_BATCH_BYTES`, `MAX_BATCH_CHANGES`, `MAX_WORKING_BODIES`, `createDocumentCollectionServices`, `decodePathCursor`, `encodePathCursor`, `pathSetCollision`, `pathViolation`, `prepareManagedEdition`, `rankingPrefix` and `windowUtf16`.
- **DC-125** The created services are exactly `collections`, `catalogue`, `writing`, `managed`, `adoption`, `reading`, `members`, `search`, `grep` and `mountEdition`, so that none reads a text by itself.
- **DC-96** `@offscreen/document-collections/schemas` exports at runtime exactly `DOCUMENT_LIMITS`, `collectionDocumentPageSchema`, `collectionDocumentSchema`, `collectionPageSchema`, `collectionsQuerySchema`, `documentRangeQuerySchema`, `documentSummarySchema`, `documentsQuerySchema` and `editionParamSchema`.
- **DC-97** `@offscreen/document-collections/db` exports at runtime exactly the tables under [Owned data](#owned-data), `COLLECTION_MODES`, `GRANT_ROLES`, `INDEXED_EDITION_MODES`, `MAX_BODY_BYTES`, `OPERATION_ACTIONS` and `OPERATION_RESULT_KINDS`.

## Services

More than eight, in one package: its reads, writes, search and grep serve different callers in different transactions over the same tables, and the tables have one owner.
A statement no row names holds for the package as a whole.

| Service                    | Responsible for                                                                       | Statements                                                                 | May call                                     | Not its job                            |
| -------------------------- | ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | -------------------------------------------- | -------------------------------------- |
| `CollectionService`        | Creates, retires and restores collections and changes their memberships               | DC-1 to DC-4, DC-6 to DC-10, DC-12 to DC-15, DC-93, DC-104, DC-107, DC-126 | none                                         | Changing documents                     |
| `CatalogueService`         | The collections an actor can adopt now                                                | DC-48, DC-49, DC-113                                                       | none                                         | Admitting an adoption                  |
| `EditionWritingService`    | Turns one batch of changes into the next edition, for every writer                    | DC-16 to DC-28, DC-108, DC-127 to DC-131                                   | `DocumentTextService`                        | Deciding who a managed writer is       |
| `ManagedCollectionService` | The collections a trusted consumer publishes to                                       | DC-32 to DC-38, DC-98, DC-111, DC-132                                      | `CollectionService`, `EditionWritingService` | Membership of ordinary collections     |
| `AdoptionService`          | Pins an edition for a consumer                                                        | DC-63 to DC-65, DC-101, DC-121                                             | `DocumentTextService`                        | Reading the adopted edition            |
| `EditionReadingService`    | A fixed edition in the caller's transaction: documents, history, changes and metadata | DC-39 to DC-45, DC-47, DC-99, DC-100, DC-102, DC-112, DC-133 to DC-135     | `DocumentTextService`                        | Admitting a member                     |
| `EditionFileService`       | A fixed edition as files and directories                                              | DC-60 to DC-62, DC-119, DC-120                                             | `DocumentTextService`                        | Opening a transaction or authorizing   |
| `MemberReadingService`     | What a member may see now: the current edition, documents, history and previews       | DC-11, DC-29, DC-46, DC-92                                                 | `DocumentTextService`                        | A consumer's reads of a pinned edition |
| `SearchService`            | Ranked search, in a transaction it opens or the caller's                              | DC-50 to DC-53, DC-59, DC-114, DC-115, DC-157, DC-158                      | `SnapshotService`, `DocumentTextService`     | Exact text search                      |
| `GrepService`              | Exact text search, with its bounded matchers and the one cap on workers per process   | DC-54 to DC-57, DC-137                                                     | `DocumentTextService`                        | Ranking                                |
| `DocumentTextService`      | Stores, reads and indexes the texts of documents                                      | DC-66, DC-76, DC-94, DC-138 to DC-141, DC-145                              | none                                         | Deciding who may read                  |
| `SnapshotService`          | One repeatable-read transaction for a read, tried again once when it cannot serialize | DC-77                                                                      | none                                         | What is read in it                     |

## Files

| Folder                        | Holds                                                                             | May import from                                                             |
| ----------------------------- | --------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `./`                          | The public surface and the wiring                                                 | every folder                                                                |
| `db/`                         | The table declarations                                                            | none                                                                        |
| `schemas/`                    | The browser-safe request shapes and limits                                        | none                                                                        |
| `masks/`                      | The set of documents a caller excludes                                            | `operations/`                                                               |
| `cursors/`                    | The payload of an opaque cursor                                                   | none                                                                        |
| `lines/`                      | The matching lines of one body                                                    | none                                                                        |
| `operations/`                 | What every operation shares: actor, refusals, digests, receipts and the root lock | `db/`                                                                       |
| `versions/`                   | Editions and document versions as stored, and the shapes of reading them          | `db/`, `operations/`, `masks/`                                              |
| `texts/`                      | Document texts: stored, read back verified and indexed                            | `db/`, `versions/`, `operations/`                                           |
| `collections/`                | Collections, their memberships and lifecycle, and the catalogue                   | `db/`, `operations/`, `schemas/`, `cursors/`, `versions/`                   |
| `collections/adoption/`       | Pinning an edition for a consumer                                                 | `db/`, `operations/`, `versions/`, `texts/`, `reading/search/`              |
| `writing/editions/`           | Changes to documents and the next edition they make                               | `db/`, `operations/`, `texts/`, `schemas/`                                  |
| `writing/managed/`            | Collections a trusted consumer publishes to                                       | `db/`, `operations/`, `collections/`, `writing/editions/`                   |
| `reading/editions/`           | Reading a fixed edition in the caller's transaction                               | `operations/`, `versions/`, `texts/`, `masks/`                              |
| `reading/files/`              | A fixed edition read as files and directories                                     | `versions/`, `texts/`, `writing/editions/`                                  |
| `reading/members/`            | Reading as a current member                                                       | `db/`, `operations/`, `versions/`, `texts/`, `cursors/`                     |
| `reading/search/`             | Ranked search                                                                     | `db/`, `operations/`, `versions/`, `texts/`, `masks/`, `lines/`, `cursors/` |
| `reading/grep/`               | Exact text search                                                                 | `db/`, `operations/`, `versions/`, `texts/`, `masks/`, `lines/`             |
| `adapters/mastra-filesystem/` | The read-only agent filesystem over one edition                                   | `reading/files/`, `versions/`, `operations/`                                |

| File                                                    | Its job                                                                                                                            | Must not hold                                                                                         |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `index.ts`                                              | The package's public surface                                                                                                       | Wiring (`document-collections.module.ts`)                                                             |
| `document-collections.module.ts`                        | The one factory, which connects the services, and the one worker client of the process                                             | Operations (the services)                                                                             |
| `db/index.ts`                                           | The `./db` export                                                                                                                  | Declarations (the table files)                                                                        |
| `db/columns.table.ts`                                   | Column types and checks the tables share                                                                                           | Tables (the other table files)                                                                        |
| `db/collection.table.ts`                                | Collection roots, grants and operation receipts                                                                                    | Editions (`db/edition.table.ts`)                                                                      |
| `db/edition.table.ts`                                   | Editions and indexed editions                                                                                                      | Document versions (`db/version.table.ts`)                                                             |
| `db/version.table.ts`                                   | Documents and their versions                                                                                                       | Search text (`db/search.table.ts`)                                                                    |
| `db/search.table.ts`                                    | Search text, chunks and the body size limit                                                                                        | Version intervals (`db/version.table.ts`)                                                             |
| `schemas/index.ts`                                      | The `./schemas` export                                                                                                             | Route shapes (`schemas/collection-routes.schema.ts`)                                                  |
| `schemas/collection-routes.schema.ts`                   | The request and response shapes of the collection routes                                                                           | Write batch shapes (`writing/editions/changes.schema.ts`)                                             |
| `schemas/limits.types.ts`                               | The path and title limits, also read in a browser                                                                                  | Body and batch limits (`writing/editions/batch.rules.ts`)                                             |
| `operations/invalid-input.mapper.ts`                    | A schema error as the issues a refusal lists                                                                                       | Validation (`collections/collection.schema.ts`)                                                       |
| `operations/identifier.rules.ts`                        | Whether a text is a UUID, in any letter case                                                                                       | Checking a request shape (its schema file)                                                            |
| `operations/like-pattern.rules.ts`                      | The `LIKE` pattern that matches a text literally as a substring                                                                    | Running the query (the repository or mapper that asks)                                                |
| `cursors/cursor-payload.rules.ts`                       | The fields of one bounded base64url JSON cursor                                                                                    | What a cursor binds to (the rules file of each cursor)                                                |
| `operations/operation.types.ts`                         | The actor, the shared refusals, the locked root and the receipt shapes                                                             | Results of one operation, which stay with its feature                                                 |
| `operations/operation-digest.rules.ts`                  | The canonical digest of an operation's meaning                                                                                     | Replay decisions (`collections/owner-write.rules.ts` and `writing/editions/write-admission.rules.ts`) |
| `operations/operation-receipt.repository.ts`            | Reads and writes of operation receipts                                                                                             | Deciding what a receipt answers (the writing service)                                                 |
| `operations/collection-lock.repository.ts`              | The root lock and the current role read under it                                                                                   | A member read's shared lock (`reading/members/read-access.repository.ts`)                             |
| `operations/serialization.rules.ts`                     | Whether an error is a serialization failure                                                                                        | The retry (`operations/snapshot.service.ts`)                                                          |
| `operations/snapshot.service.ts`                        | `SnapshotService`: runs a read in one repeatable-read transaction, retried once on a serialization failure                         | Authorizing or reading (the calling service)                                                          |
| `operations/statement-timeout.rules.ts`                 | Whether an error is a statement timeout                                                                                            | Setting the timeout (`reading/search/search.repository.ts`)                                           |
| `versions/edition.repository.ts`                        | Edition rows, what is indexed of them and the isolation they are read in                                                           | Document versions (`versions/document-version.repository.ts`)                                         |
| `versions/document-version.repository.ts`               | Reads of document versions: live documents, files, history and the delta of an edition                                             | Writes (`writing/editions/edition-write.repository.ts`)                                               |
| `versions/edition.types.ts`                             | The shapes of an exact read: edition, documents and selections                                                                     | Write shapes (`writing/editions/edit.types.ts`)                                                       |
| `versions/edition-scope.mapper.ts`                      | The SQL condition of the versions live at an edition                                                                               | Other listing filters (`versions/document-version.repository.ts`)                                     |
| `versions/document-listing.mapper.ts`                   | A document page without the text digests                                                                                           | Paging (`versions/page.rules.ts`)                                                                     |
| `versions/page.rules.ts`                                | Page limits and the split of one page from its continuation                                                                        | Cursor encoding (`reading/members/path-cursor.rules.ts`)                                              |
| `texts/document-text.service.ts`                        | `DocumentTextService`: reads bodies verified, stores new ones, keeps the search text and reads one live document                   | Deciding who may read (the calling service)                                                           |
| `texts/search-text.repository.ts`                       | Reads and writes of the derived search text and its chunks                                                                         | Ranking statements (`reading/search/search-statement.mapper.ts`)                                      |
| `texts/body.rules.ts`                                   | Validation, hashing and chunking of a body                                                                                         | Storing it (`texts/document-text.service.ts`)                                                         |
| `texts/range.rules.ts`                                  | UTF-16 ranges and windows of a text                                                                                                | Page limits (`versions/page.rules.ts`)                                                                |
| `collections/collection.service.ts`                     | `CollectionService`: creation, the root claim, memberships, retire and restore                                                     | Document changes (`writing/editions/edition-writing.service.ts`)                                      |
| `collections/collection.repository.ts`                  | Collection roots, genesis editions and memberships                                                                                 | The root lock (`operations/collection-lock.repository.ts`)                                            |
| `collections/collection.schema.ts`                      | The accepted shapes of creation, membership and lifecycle input                                                                    | Title bounds (`collections/title.rules.ts`)                                                           |
| `collections/collection.types.ts`                       | The results of collection writes                                                                                                   | Catalogue shapes (`collections/catalogue.types.ts`)                                                   |
| `collections/catalogue.service.ts`                      | `CatalogueService`: one page of the collections an actor can adopt                                                                 | Changing a collection (`collections/collection.service.ts`)                                           |
| `collections/catalogue.repository.ts`                   | The catalogue query                                                                                                                | The filters as conditions (`collections/catalogue-filter.mapper.ts`)                                  |
| `collections/catalogue.types.ts`                        | The shapes of a catalogue page                                                                                                     | Cursor encoding (`collections/catalogue.rules.ts`)                                                    |
| `collections/catalogue.rules.ts`                        | Catalogue limits, filter validation and the bound cursor                                                                           | The query (`collections/catalogue.repository.ts`)                                                     |
| `collections/catalogue-filter.mapper.ts`                | The catalogue's collection and scope filters as SQL conditions                                                                     | The query (`collections/catalogue.repository.ts`)                                                     |
| `collections/grant.rules.ts`                            | What a role change does and when an owner is the last                                                                              | Changing rows (`collections/collection.repository.ts`)                                                |
| `collections/owner-write.rules.ts`                      | What a receipt of an Owner write replays                                                                                           | Edition receipts (`writing/editions/write-admission.rules.ts`)                                        |
| `collections/root-claim.rules.ts`                       | What a repeated creation returns                                                                                                   | Inserting the root (`collections/collection.repository.ts`)                                           |
| `collections/title.rules.ts`                            | The title length bound                                                                                                             | Validation messages (`collections/collection.schema.ts`)                                              |
| `collections/adoption/adoption.service.ts`              | `AdoptionService`: admission of an exact or the current edition and its pin                                                        | Indexing statements (`texts/search-text.repository.ts`)                                               |
| `collections/adoption/adoption.repository.ts`           | The edition to pin, its unindexed texts and the pin row                                                                            | The root lock (`operations/collection-lock.repository.ts`)                                            |
| `collections/adoption/adoption.types.ts`                | The pin and admission shapes                                                                                                       | Eligibility decisions (`collections/adoption/eligibility.rules.ts`)                                   |
| `collections/adoption/eligibility.rules.ts`             | Whether a root allows adoption                                                                                                     | The same as the catalogue's SQL (`collections/catalogue-filter.mapper.ts`)                            |
| `collections/adoption/pin-mode.rules.ts`                | Whether a pin is indexed eagerly                                                                                                   | Writing the pin (`collections/adoption/adoption.repository.ts`)                                       |
| `writing/editions/edition-writing.service.ts`           | `EditionWritingService`: the locked commit of one batch, its admission, plan and writes, and member edits in their own transaction | Storing texts (`texts/document-text.service.ts`)                                                      |
| `writing/editions/edition-write.repository.ts`          | Reads of the head and open versions and writes of editions, documents and intervals                                                | Exact reads (`versions/document-version.repository.ts`)                                               |
| `writing/editions/write-admission.rules.ts`             | What a receipt answers and why a fresh write is refused                                                                            | Locking (`writing/editions/edition-writing.service.ts`)                                               |
| `writing/editions/edit-plan.rules.ts`                   | The intervals each change closes and opens, collisions, no-ops and the committed result                                            | Batch validation (`writing/editions/batch.rules.ts`)                                                  |
| `writing/editions/batch.rules.ts`                       | A batch validated, normalized and limited                                                                                          | Path rules (`writing/editions/path.rules.ts`)                                                         |
| `writing/editions/path.rules.ts`                        | Which paths and path sets are allowed                                                                                              | Applying changes (`writing/editions/edit-plan.rules.ts`)                                              |
| `writing/editions/changes.schema.ts`                    | The accepted shapes of a batch and a single edit                                                                                   | Cross-change checks (`writing/editions/batch.rules.ts`)                                               |
| `writing/editions/field.rules.ts`                       | The schema of one bounded text field (DC-86)                                                                                       | The batch shapes (`writing/editions/changes.schema.ts`)                                               |
| `writing/editions/changes.types.ts`                     | The shapes of a prepared batch                                                                                                     | The plan it becomes (`writing/editions/edit.types.ts`)                                                |
| `writing/editions/edit.types.ts`                        | The shapes of a write: plan, operation and result                                                                                  | Input shapes (`writing/editions/changes.schema.ts`)                                                   |
| `writing/managed/managed-collection.service.ts`         | `ManagedCollectionService`: creating, committing to and reading a manager's collection                                             | The edition commit (`writing/editions/edition-writing.service.ts`)                                    |
| `writing/managed/managed.repository.ts`                 | What a manager's read needs of a managed collection                                                                                | Creating the root (`collections/collection.service.ts`)                                               |
| `writing/managed/managed.schema.ts`                     | The accepted shapes of a manager and a creation                                                                                    | Batch shapes (`writing/editions/changes.schema.ts`)                                                   |
| `writing/managed/managed.types.ts`                      | The manager context, prepared edition and results                                                                                  | Validation (`writing/managed/managed-preparation.rules.ts`)                                           |
| `writing/managed/managed-preparation.rules.ts`          | A managed candidate validated and hashed without a database                                                                        | Committing it (`writing/managed/managed-collection.service.ts`)                                       |
| `reading/editions/edition-reading.service.ts`           | `EditionReadingService`: documents, paths, history, changes and metadata of one edition                                            | Member admission (`reading/members/member-reading.service.ts`)                                        |
| `reading/editions/history.rules.ts`                     | The history cursor, limit and which document is readable                                                                           | The query (`versions/document-version.repository.ts`)                                                 |
| `reading/files/edition-file.service.ts`                 | `EditionFileService`: reads, tests, stats and lists files and directories of one edition                                           | Transactions and authorization (`adapters/mastra-filesystem/edition-filesystem.tool.ts`)              |
| `reading/files/file-entries.mapper.ts`                  | Mount paths as logical paths and rows as directory entries                                                                         | Reading rows (`reading/files/edition-file.service.ts`)                                                |
| `reading/members/member-reading.service.ts`             | `MemberReadingService`: a member's current edition, documents, history and previews, each in a transaction holding the member row  | Consumer reads (`reading/editions/edition-reading.service.ts`)                                        |
| `reading/members/read-access.repository.ts`             | The root and the member's share-locked row                                                                                         | The write lock (`operations/collection-lock.repository.ts`)                                           |
| `reading/members/read-access.rules.ts`                  | Whether a member may read                                                                                                          | Locking the row (`reading/members/read-access.repository.ts`)                                         |
| `reading/members/path-cursor.rules.ts`                  | The opaque path cursor bound to one view                                                                                           | Catalogue cursors (`collections/catalogue.rules.ts`)                                                  |
| `reading/search/search.service.ts`                      | `SearchService`: indexed, on-demand and working-text ranking in one snapshot                                                       | The statements (`reading/search/search-statement.mapper.ts`)                                          |
| `reading/search/search.repository.ts`                   | Executes the search statements                                                                                                     | Building them (`reading/search/search-statement.mapper.ts`)                                           |
| `reading/search/search-statement.mapper.ts`             | The ranked and metadata statements                                                                                                 | Running them (`reading/search/search.repository.ts`)                                                  |
| `reading/search/search-hits.mapper.ts`                  | Rows and ranked bodies as hits and their cursor keys                                                                               | Ordering (`reading/search/ranked-hits.rules.ts`)                                                      |
| `reading/search/search.types.ts`                        | The shapes of search requests, statement rows, hits and results                                                                    | Planning (`reading/search/search-plan.rules.ts`)                                                      |
| `reading/search/search-plan.rules.ts`                   | A request validated into a plan, and a page from its hits                                                                          | Cursor encoding (`reading/search/cursor.rules.ts`)                                                    |
| `reading/search/cursor.rules.ts`                        | The search cursor bound to edition, mode and query                                                                                 | Path cursors (`reading/members/path-cursor.rules.ts`)                                                 |
| `reading/search/query.rules.ts`                         | Query validation, literal patterns, the best line and its excerpt                                                                  | Hit ordering (`reading/search/ranked-hits.rules.ts`)                                                  |
| `reading/search/ranked-hits.rules.ts`                   | The order and page of ranked hits                                                                                                  | Scoring (`reading/search/search-statement.mapper.ts`)                                                 |
| `reading/search/ranking-bounds.rules.ts`                | The bounded prefix and batches of unindexed or working text                                                                        | Decoding (`texts/document-text.service.ts`)                                                           |
| `reading/grep/grep.service.ts`                          | `GrepService`: admission of a grep, its pages within the deadline, the page loop and its matchers                                  | The worker threads (`reading/grep/match-worker.client.ts`)                                            |
| `reading/grep/match-worker.client.ts`                   | Starts the grep worker threads under the cap of the process                                                                        | Matching bodies (`reading/grep/bounded-matcher.state.ts`)                                             |
| `reading/grep/bounded-matcher.state.ts`                 | The matching of one grep in one worker, until it stops                                                                             | The cap on workers (`reading/grep/match-worker.client.ts`)                                            |
| `reading/grep/match-worker.entry.ts`                    | Where the matcher thread starts                                                                                                    | Line extraction (`lines/lines.rules.ts`)                                                              |
| `reading/grep/grep-tally.state.ts`                      | What one scan has examined and found, against its bounds                                                                           | Fetching pages (`reading/grep/grep.service.ts`)                                                       |
| `reading/grep/grep-page.repository.ts`                  | Executes the page statements and their timeout                                                                                     | Building them (`reading/grep/grep-page.mapper.ts`)                                                    |
| `reading/grep/grep-page.mapper.ts`                      | The page statements of grep                                                                                                        | Narrowing a pattern (`reading/grep/dialect.rules.ts`)                                                 |
| `reading/grep/grep-options.mapper.ts`                   | Caller options as scan options and their bounds                                                                                    | The scan (`reading/grep/grep.service.ts`)                                                             |
| `reading/grep/grep.rules.ts`                            | Decode batches of one page                                                                                                         | Line matching (`lines/lines.rules.ts`)                                                                |
| `reading/grep/dialect.rules.ts`                         | The accepted regular expression dialect and its PostgreSQL form                                                                    | Running it (`reading/grep/grep-page.repository.ts`)                                                   |
| `lines/lines.rules.ts`                                  | The matching lines of one body within bounds                                                                                       | Time bounds (`reading/grep/bounded-matcher.state.ts`)                                                 |
| `reading/grep/grep.types.ts`                            | The shapes of pages, scans and results                                                                                             | Errors (`reading/grep/grep.errors.ts`)                                                                |
| `reading/grep/grep.errors.ts`                           | The refusals and stops grep throws                                                                                                 | Result shapes (`reading/grep/grep.types.ts`)                                                          |
| `masks/mask.rules.ts`                                   | Which excluded ids are accepted                                                                                                    | The SQL condition (`masks/mask.mapper.ts`)                                                            |
| `masks/mask.mapper.ts`                                  | The accepted ids as an SQL condition                                                                                               | Validation (`masks/mask.rules.ts`)                                                                    |
| `adapters/mastra-filesystem/edition-filesystem.tool.ts` | Mastra's read-only `WorkspaceFilesystem` over one edition: every read authorized in its own snapshot, every write refused          | The reads themselves (`reading/files/edition-file.service.ts`)                                        |

## Owned data

The columns are in [the table declarations](src/db/index.ts); the migrations are in [`@offscreen/db`](../../foundation/db/README.md).

| Data                          | Kept until                                        | Erased by                       | Statements          |
| ----------------------------- | ------------------------------------------------- | ------------------------------- | ------------------- |
| `document_collection`         | [Not settled](#open-questions)                    | [Not settled](#open-questions)  | DC-68, DC-70        |
| `collection_edition`          | Its collection goes                               | [Not settled](#open-questions)  | DC-68, DC-70        |
| `collection_document`         | Its collection goes                               | [Not settled](#open-questions)  | DC-69, DC-70        |
| `collection_document_version` | Its collection goes                               | [Not settled](#open-questions)  | DC-66, DC-68, DC-69 |
| `collection_grant`            | The membership is revoked                         | `collections.revokeRole`        | DC-4                |
| `collection_operation`        | Its collection goes                               | [Not settled](#open-questions)  | DC-30, DC-72        |
| `collection_indexed_edition`  | Its collection goes                               | [Not settled](#open-questions)  | DC-121              |
| `collection_search_text`      | No current or adopted edition needs it for search | The next change of the document | DC-145, DC-146      |
| `collection_search_chunk`     | Its search text goes                              | The next change of the document | DC-145, DC-146      |

- **DC-67** The package is the only writer of its tables, and the only unit that writes or erases its collections' bodies in [Text Versioning's store](../../foundation/text-versioning/REQUIREMENTS.md#stored-texts), under the collection as their scope. (inspection)
- **DC-142** When a body identical to a live one of the collection is written, that one is used again and no second one is stored.
- **DC-145** The search text is a derived index of committed bodies: it can be rebuilt from them, and decides neither what a read finds, nor who may read, nor where a text comes from.
- **DC-146** Text is answered from the search index only when it hashes to the digest of the body.
- **DC-68** The edition numbers of a collection follow one another from 0; a committed edition, version or body never changes, and the end of a version is set once.
- **DC-69** At every edition each live path and each document has at most one live version, and the body of every version is a stored text of the same collection; the database enforces it.
- **DC-70** Collections, editions, documents, versions and bodies are kept for the life of the collection; only erasure (DC-66) removes content. (inspection)
- **DC-154** The database role of the applications can neither delete a stored body nor change it, except by erasure ([TV-37, TV-38](../../foundation/text-versioning/REQUIREMENTS.md#owned-data)).
- **DC-71** Another unit may hold a foreign key to a collection and to an exact edition; every other read and write goes through this package. (inspection)
- **DC-72** The record of an operation holds its actor, action, digest of the input and outcome, never a text. (inspection)

## Invariants

- **DC-73** Every operation is admitted inside its own transaction, in exactly one way: by a current role, as a public read (DC-11), as an Owner's look at a retired collection (DC-9), by the matching manager scope, or by the consumer's own authorization (DC-47).
- **DC-143** A missing collection and one the actor may not see give the same answer, `not_available`.
- **DC-144** A path, id, edition, continuation or mounted view grants nothing.
- **DC-74** A change of membership or visibility holds for every operation admitted after it commits; one already admitted may complete.
- **DC-75** Concurrent writes to one collection behave as if they came one after the other: none is lost or overwritten, and one with a stale version or base is refused.
- **DC-147** Concurrent demotions and revocations never leave a collection without an Owner.
- **DC-76** Every read verifies the digest of every body it returns; a missing or corrupt body fails the operation with an integrity error, and is neither reported as `not_available` nor replaced.
- **DC-94** A read follows every chain of differences the collection has written; a longer one is malformed and fails as DC-76 says.
- **DC-77** A search, a grep and each read of a file see one consistent state of the edition.
- **DC-78** A search or grep that could not examine its whole scope says `incomplete`; a limit the caller chose is not incompleteness.
- **DC-153** What an incomplete search or grep returns is admitted, names its source and keeps its order and continuation exactly as a complete one.
- **DC-79** A committed adoption reads its exact edition for good, whatever is later edited, revoked, hidden or retired at the source.
- **DC-148** A retirement or revocation either precedes the admission of an adoption or follows the consumer's commit.
- **DC-80** A write is reported only after it commits; a caller who does not know whether it did repeats the operation id and receives the committed outcome or a first execution, never a second edition.
- **DC-152** A committed edition survives a restart of the process and of the database ([durability](../../../docs/system/durability-and-recovery.md)). (inspection)
- **DC-81** If decoding capacity is exhausted, the operation fails with [Text Versioning's busy error](../../foundation/text-versioning/REQUIREMENTS.md#required-behavior) and changes nothing.
- **DC-82** No call to a network, an object store or another outside service happens inside a write transaction. (inspection)
- **DC-83** Refusals and errors name fields, rules and identifiers, never the text of a document.
- **DC-149** Each issue of an `invalid_input` begins with its field, with `(input)` for the input as a whole, or with `manager` for the manager a trusted caller names.

## Bounds

- **DC-150** **Limit:** a request over a limit is refused before any effect, or a retrieval ends as `incomplete`; nothing is cut without saying so.
- **DC-84** **Limit:** a body has at most the bytes of `MAX_BODY_BYTES` in UTF-8.
- **DC-85** **Limit:** a batch, ordinary or managed, holds at most `MAX_BATCH_CHANGES` changes and `MAX_BATCH_BYTES` of bodies.
- **DC-86** **Limit:** paths, titles, media types and labels stay within `DOCUMENT_LIMITS` and the bounds of the change schema.
- **DC-87** **Limit:** a preview returns at most `MAX_WINDOW_UNITS` of text.
- **DC-151** **Limit:** a page of the catalogue, of documents, of history, of changes or of search hits holds at most `MAX_PAGE` items.
- **DC-155** A page limit is rounded down and is at least 1; a page without one holds 50 collections of the catalogue, and `MAX_PAGE` items of anything else.
- **DC-156** **Limit:** one read of metadata names at most 5,000 documents.
- **DC-88** **Limit:** a search query and a grep pattern have at most 1,000 UTF-16 units and a title filter 200.
- **DC-118** **Limit:** a set of excluded documents holds at most `MAX_MASKED_DOCUMENTS` ids.
- **DC-89** **Limit:** one ranked search ends within its time budget and ranks at most `MAX_WORKING_BODIES` and `MAX_WORKING_TOTAL_BYTES` of unindexed or working text.
- **DC-90** **Limit:** one grep examines at most `MAX_SCAN_BYTES` of bodies and ends by the caller's deadline.
- **DC-93** **Limit:** a copy holds at most `MAX_COPY_DOCUMENTS` documents; copying a larger edition returns `too_large`. (not built)

| Policy value                | Value                                                      | Serves         |
| --------------------------- | ---------------------------------------------------------- | -------------- |
| `MAX_BODY_BYTES`            | 8 MiB                                                      | DC-84          |
| `MAX_BATCH_CHANGES`         | 256                                                        | DC-85          |
| `MAX_BATCH_BYTES`           | 8 MiB                                                      | DC-85          |
| Path                        | 320 UTF-16 units, 1,024 UTF-8 bytes, 16 segments           | DC-86          |
| Title, media type, labels   | 200 characters, 255 characters, 32 labels of 64 characters | DC-86          |
| `MAX_WINDOW_UNITS`          | 32,768 UTF-16 units                                        | DC-87          |
| `MAX_PAGE`                  | 100                                                        | DC-151, DC-155 |
| `MAX_MASKED_DOCUMENTS`      | 5,000                                                      | DC-118         |
| `DEFAULT_SEARCH_TIMEOUT_MS` | 10 s                                                       | DC-89          |
| `MAX_WORKING_BODIES`        | 500                                                        | DC-89, DC-121  |
| `MAX_WORKING_TOTAL_BYTES`   | 64 MiB                                                     | DC-89, DC-121  |
| `MAX_SCAN_BYTES`            | 64 MiB                                                     | DC-90          |
| `MAX_COPY_DOCUMENTS`        | 5,000                                                      | DC-93          |

## Best effort

- **DC-91** The order of a content search is the same each time, but no degree of relevance is promised: a phrase that crosses two ranked pieces of a text may not rank, while grep still finds it. (inspection)

## Concerns

| Concern                   | Answer                                                                                                     |
| ------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Authorization             | DC-5, DC-46, DC-47, DC-73, DC-74, DC-143, DC-144                                                           |
| Untrusted input           | DC-2, DC-17, DC-53, DC-55, DC-56, DC-113, DC-115, DC-129, DC-136, DC-149                                   |
| Secrets and personal data | DC-72, DC-83                                                                                               |
| Concurrent calls          | DC-23, DC-75, DC-101, DC-147, DC-148                                                                       |
| Repetition and retry      | DC-30, DC-31, DC-80, DC-105, DC-111                                                                        |
| A dependency fails        | DC-76, DC-80, DC-81, DC-133, DC-152                                                                        |
| Atomicity                 | DC-20, DC-32, DC-34                                                                                        |
| Retention and erasure     | DC-66, DC-70, DC-138 to DC-141, DC-154 and the [open questions](#open-questions)                           |
| Telemetry                 | None: the package logs nothing. A bounded answer says so (DC-78), and the database package traces queries. |
| Paid or external calls    | None: it calls only its database, and its own worker threads.                                              |

## Not required

- Encoding of texts, chains of differences and the storage of bodies: [Text Versioning](../../foundation/text-versioning/REQUIREMENTS.md). Transactions: [db](../../foundation/db/REQUIREMENTS.md).
- Story meaning, disclosure, the Storyteller's private working files, deciding when to fork, agent execution and money: [Story Play](../../domain/story-play/REQUIREMENTS.md), [Stories](../../domain/stories/REQUIREMENTS.md), [Agents](../../ai/agents/REQUIREMENTS.md) and [Usage](../../commerce/usage/REQUIREMENTS.md).
- Writing by agents: they write only Story Play's private working files, which reach a collection only through managed publication.
- HTTP routes and UI: the apps and web packages. A product route for ordinary writes is the API's.
- Access to single documents or folders, grants to groups, domains or links, staff bypass, nested collections, empty folders, branches and merges, upstream synchronization, storage in Git, a separate search service, semantic retrieval and text differences between versions.
- Backup and restore: [durability and recovery](../../../docs/system/durability-and-recovery.md).

## Open questions

- **Needs clarification:** who may invoke erasure and a security or legal withdrawal, and whether a withdrawal reaches committed adoptions and copies in other collections. Decides: the owner, with [privacy and data lifecycle](../../../docs/system/privacy-and-data-lifecycle.md). Waits: DC-66, DC-138 to DC-141; until then nobody may invoke either.
- **Needs clarification:** what happens to a collection when its last Owner's account closes while it has other members, and how long is a collection without members kept? A collection that only its deleted Owner had goes [30 days after the deletion](../../../docs/product/policies/privacy-and-data.md#when-an-account-is-deleted). Decides: the owner. Waits: the retention of every table that goes with its collection.
- **Needs clarification:** the objectives for the latency, capacity and lock time of search, grep, edits and adoption. Decides: the owner, with a stated workload ([performance and capacity](../../../docs/system/performance-and-capacity.md)). Waits: an objective under Bounds.
