# packages/platform/document-collections requirements

- **ID prefix:** `DC`
- **Kind:** server package
- **Owns:** versioned collections of text documents: stable identities, immutable versions and editions, collaboration, public reading, retirement, copies and forks, managed publication, frozen adoption, and bounded reads, search, grep and a read-only filesystem view for agent tools.
- **Does not own:** text encoding and stored bodies ([Text Versioning](../../foundation/text-versioning/REQUIREMENTS.md)), connections and transactions ([db](../../foundation/db/REQUIREMENTS.md)), stories, disclosure, working files and agent execution ([Story Play](../../domain/story-play/REQUIREMENTS.md), [Stories](../../domain/stories/REQUIREMENTS.md)), HTTP and UI (the apps and web packages).

## Purpose

A generic store of versioned document collections, independent of any transport.
It holds ordinary collections, which people create, share, publish and copy, and managed ones, which a package keeps for something of its own.
Today each story has a managed one, its [Library](../../../docs/product/storyteller/library-and-workbench.md#the-library), and adopts editions of ordinary ones as reference material.
Consumers: `@offscreen/stories` (managed creation, adoption), `@offscreen/story-play` (exact reads, search, grep, the filesystem view), `@offscreen/library` (the reads of an edition, the publication of its changes and the Storyteller's search), the API (catalogue and member reads), `@offscreen/stories-web` (`./schemas`), `tools/db-migrations` (`./db`).

## Promises

- **DC-P1** **What was written is what is read.** A document comes back exactly as it was written, to the last character. A text that is damaged or missing is reported as that, and is never repaired, replaced or shown as empty.
  For: [history is exact and persistent](../../../docs/product/foundations/vision.md#history-is-exact-and-persistent), [exact matters come from the exact record](../../../docs/product/storyteller/memory-and-research.md#current-truth-and-history), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-164).
- **DC-P2** **The past stays as it was.** Every set of changes that changes something makes a new state of the collection. Every earlier state can still be read, with nothing in it that came later, unless it was erased (DC-P11). A document stays the same document when it is renamed, changed, removed or brought back.
  For: [current truth and history](../../../docs/product/storyteller/memory-and-research.md#current-truth-and-history), [a record keeps its identity](../../../docs/product/storyteller/memory-and-research.md#recording-what-the-story-depends-on), [forks](../../../docs/product/story/continuity-and-history.md#forks), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-55, SP-147, SP-162).
- **DC-P3** **All of a change or none of it.** Changes that belong together are kept together or not at all. Whoever changes something that has changed in the meantime is told so and overwrites nothing.
  For: [commits](../../../docs/system/data-integrity.md#invariants), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-81).
- **DC-P4** **A change sent again counts once.** It gets its first answer again, also when nobody knew whether the first try had arrived.
  For: [command identity](../../../docs/system/data-integrity.md#required-behavior), [unknown outcomes are read, never repeated](../../../docs/system/durability-and-recovery.md#required-behavior), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-82).
- **DC-P5** **Read only by those who may.** A collection starts private. Its Owners decide who reads it and who changes it, and can take it out of use. What they take away ends with the next request. Everybody else gets the same answer as if it did not exist, and no name, number or address opens anything by itself. The record of a change and the reason of a refusal hold no words of a document. That a title or a path can still stand in the address of a request is a defect.
  For: [authorization](../../../docs/system/identity-and-access.md#authorization), [no private content in ordinary telemetry](../../../docs/system/privacy-and-data-lifecycle.md#invariants), [who sees a story](../../../docs/product/policies/privacy-and-data.md#who-sees-a-story), [Stories Web](../../web/stories/REQUIREMENTS.md) (STW-44).
- **DC-P6** **A managed collection changes only with what it belongs to.** A package can keep a collection for one thing of its own. Only that package can change it, only for that thing, and together with its own changes. Nobody can open, share or edit it as if it were a collection of their own.
  For: [publication](../../../docs/product/storyteller/library-and-workbench.md#publication), [the workspace is never the story](../../../docs/product/storyteller/library-and-workbench.md#invariants), [Stories](../../domain/stories/REQUIREMENTS.md) (STY-13), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-81).
- **DC-P7** **What was taken in is kept.** A package can take in a collection for one thing of its own, if the person it acts for may use it at that moment, as it then is. From then on it reads exactly that, whatever is later changed, taken away or put out of use, unless the law or safety requires it to go, and it gets no right to the collection itself.
  For: [adopted sources](../../../docs/system/identity-and-access.md#adopted-sources), [what a story is stays fixed](../../../docs/product/story/configuration.md#changing-the-configuration), [Stories](../../domain/stories/REQUIREMENTS.md) (STY-16, STY-45).
- **DC-P8** **What is there can be found.** A person finds the collections that they may use. Documents are found by name or by their words, and the answer says which document it is and where the words stand. A search that could not look everywhere says so.
  For: [working from the story's sources](../../../docs/product/storyteller/memory-and-research.md#working-from-the-storys-sources), [beginning](../../../docs/product/experience/story-creation.md#beginning), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-54, SP-56), [Stories Web](../../web/stories/REQUIREMENTS.md) (STW-44).
- **DC-P10** **Large things are refused, not cut.** A text, a set of changes, a page and a search each have a limit on their size or their time. What is over it is refused before anything happens, comes in further pages, or is said to be incomplete.
  For: [submitted input is size-bounded](../../../docs/system/performance-and-capacity.md#admission-and-bounds), [work is bounded by construction](../../../docs/system/performance-and-capacity.md#invariants), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-62).
- **DC-P11** **What must go is gone.** An erased text is gone from every version and every search and does not come back, and what was not erased stays whole. Erasing is not built yet.
  For: [erasure reaches every copy](../../../docs/system/privacy-and-data-lifecycle.md#erasure), [when an account is deleted](../../../docs/product/policies/privacy-and-data.md#when-an-account-is-deleted).
- **DC-P12** **One store for every package.** Every server-side package keeps, reads and searches documents through the operations of this one, inside its own transaction where it needs that, and none sees the inside. It can check a change before making it, and a refusal says what was wrong.
  For: [one authority per fact](../../../docs/system/data-integrity.md#invariants), [Stories](../../domain/stories/REQUIREMENTS.md), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-62, SP-81), [the API](../../../apps/api/REQUIREMENTS.md).

## Interface

### Offers

| Name                                                                                                         | Kind      | Statements                                           |
| ------------------------------------------------------------------------------------------------------------ | --------- | ---------------------------------------------------- |
| `createDocumentCollectionServices`, `DocumentCollectionServices`                                             | function  | DC-125                                               |
| `collections`: `createCollection`, `setRole`, `revokeRole`, `retireCollection`, `restoreCollection`          | methods   | DC-1 to DC-9, DC-104, DC-105, DC-161, DC-165, DC-167 |
| `catalogue.listCollections`                                                                                  | method    | DC-48, DC-113, DC-159, DC-163                        |
| `writing`: `applyBatch`, `editDocument`                                                                      | methods   | DC-16 to DC-28, DC-128 to DC-131, DC-165             |
| `managed`: `createCollection`, `commitEdition`, `readCurrentEdition`; `prepareManagedEdition`                | methods   | DC-30, DC-32 to DC-38, DC-98, DC-132                 |
| `adoption`: `requireAdoptableEdition`, `adoptCurrentEdition`                                                 | methods   | DC-63 to DC-65, DC-101, DC-121                       |
| `reading`: `readDocumentAt`, `listDocumentsAt`, `listDocumentsByPathAt`                                      | methods   | DC-39 to DC-41, DC-47, DC-102, DC-135                |
| `reading`: `readDocumentHistory`, `readEditionChanges`, `readVersionMetadata`                                | methods   | DC-42 to DC-45, DC-47, DC-99                         |
| `members`: `readCurrentEdition`, `listDocuments`, `readDocument`, `listDocumentHistory`, the two previews    | methods   | DC-29, DC-40 to DC-42, DC-46, DC-92, DC-159, DC-164  |
| `search`: `searchDocuments`, `searchDocumentsAt`, `rankWorkingBodies`; `rankingPrefix`, `MAX_WORKING_BODIES` | methods   | DC-50 to DC-53, DC-59, DC-114, DC-115                |
| `grep`: `grepEdition`, `boundedMatch`                                                                        | methods   | DC-39, DC-54 to DC-56, DC-137                        |
| `mountEdition`: a read-only filesystem over one edition                                                      | function  | DC-60 to DC-62, DC-120                               |
| `pathViolation`, `pathSetCollision`, `MAX_BATCH_CHANGES`, `MAX_BATCH_BYTES`                                  | functions | DC-85, DC-103                                        |
| `ChangeIssue`, `ChangeRefusalReason`: why a change is refused                                                | types     | DC-171                                               |
| `windowUtf16`, `encodePathCursor`, `decodePathCursor`                                                        | functions | DC-40, DC-92                                         |
| `./schemas`: the request and response shapes of the collection routes, `DOCUMENT_LIMITS`                     | schemas   | DC-84, DC-86, DC-96, DC-163, DC-164                  |
| `./db`: the nine tables and their value lists                                                                | tables    | DC-71, DC-97                                         |

### Errors

Every refusal changes nothing (DC-122).

| Error                                              | Means                                                              | What changed                              | Statements                 |
| -------------------------------------------------- | ------------------------------------------------------------------ | ----------------------------------------- | -------------------------- |
| `not_available`                                    | It is missing, or the caller may not know that it exists           | Nothing                                   | DC-31, DC-35, DC-39, DC-46 |
| `forbidden`                                        | The member's role does not allow it                                | Nothing                                   | DC-6, DC-8                 |
| `retired`                                          | The collection is retired                                          | Nothing                                   | DC-9                       |
| `last_owner`                                       | The collection would lose its last Owner                           | Nothing                                   | DC-7                       |
| `invalid_input` with issues                        | A field is outside its bounds                                      | Nothing                                   | DC-2, DC-17, DC-19, DC-83  |
| `conflict` with its reason                         | A base, a version or a removal is no longer as the caller believed | Nothing                                   | DC-21, DC-22, DC-26, DC-34 |
| `path_conflict` with the collision                 | Two live paths would collide                                       | Nothing                                   | DC-18                      |
| `operation_conflict`                               | The operation id belongs to another input                          | Nothing                                   | DC-105                     |
| `too_large`                                        | The edition to copy is larger than a copy may be                   | Nothing                                   | DC-93                      |
| `invalid_query`, `invalid_cursor`, `invalid_range` | A read cannot be understood                                        | Nothing                                   | DC-41, DC-53, DC-113       |
| `invalid_bodies`                                   | The working texts to rank are outside their bounds                 | Nothing                                   | DC-89                      |
| `incomplete` beside a result                       | A bound ended the search or grep before its whole scope            | Nothing: a read                           | DC-78                      |
| A grep pattern's error                             | Grep refuses the pattern                                           | Nothing                                   | DC-55                      |
| `BoundedMatchStopped`                              | A matcher the caller holds reached its bound                       | Nothing                                   | DC-56                      |
| Text Versioning's integrity error                  | A stored body is missing or corrupt                                | Nothing                                   | DC-76                      |
| Text Versioning's busy error                       | Decoding capacity is exhausted                                     | Nothing                                   | DC-81                      |
| The database's own error                           | A statement or the connection failed                               | Unknown when the commit's answer was lost | DC-80                      |

### Configuration

None: the package reads no setting; its database arrives with each call.

## Required behavior

### Refusals

- **DC-122** A refusal has no effect, and is returned as a typed result except where DC-123 says that it is thrown. (for DC-P3)
- **DC-123** An operation throws only for a failure of infrastructure, integrity or programming, for the refusals of grep and of the filesystem view, and with a consumer's own error from its authorization (DC-47).
  Without it, a caller could take a failure for a refusal, or for an empty answer. (for DC-P12)

### Ordinary collections

- **DC-1** When an actor creates a collection with a title and an operation id, a private ordinary collection exists with a server-assigned id, a first edition 0 with that title, and the actor as its only member, an Owner. (for DC-P5)
- **DC-2** If the title is empty, longer than 200 characters or contains NUL, or the operation id is not a UUID, creation returns `invalid_input`. (for DC-P12)

### Named collaboration

- **DC-3** When an Owner gives an account the Owner, Editor or Reader role on the whole collection, the result says whether the membership was added, changed or already so ([authorization](../../../docs/system/identity-and-access.md#authorization)). (for DC-P5)
- **DC-4** When an Owner revokes an account's membership, the result says whether it was revoked or there was none. (for DC-P5)
- **DC-5** Every member reads every retained edition; Owners and Editors change content; only Owners change membership, visibility and lifecycle, except for DC-167. (for DC-P5)
- **DC-6** If a member who is not an Owner changes a membership or retires or restores the collection, or a Reader edits content, the operation returns `forbidden`. (for DC-P5)
- **DC-7** If demoting or revoking an Owner would leave the collection without one, the operation returns `last_owner`.
  Without it, one wrong step would leave a collection that nobody can manage; the deletion of an account is another case (DC-168). (for DC-P5)
- **DC-168** When the account of its only Owner is deleted, a collection that has other members, or is public, stays: that account is no longer a member, the others keep the access they had, and none of them becomes its Owner by that. (not built)
  Without it, a person who leaves would take from others what they share. (for DC-P5)
- **DC-167** When an administrator gives an ordinary collection a new Owner, also one without any or a retired one, that account becomes an Owner, and its editions, other members and visibility stay as they were. (not built)
  Without it, nobody could manage a collection again whose Owner has left. (for DC-P5)

### Retirement

- **DC-8** When an Owner retires an active ordinary collection or restores a retired one, its editions, members and visibility stay as they were; doing either again returns `unchanged`.
  Without it, taking a collection out of use would be a deletion. (for DC-P2, DC-P5)
- **DC-9** While a collection is retired, its Owners read every retained edition, and edits and membership changes, except for DC-167, return `retired`.
  Without it, a collection that was taken out of use would go on changing. (for DC-P5)
- **DC-104** While a collection is retired, reads by other members and every new adoption, copy and public read return `not_available`, and the catalogue leaves it out. (for DC-P5)

### Public current edition

- **DC-10** When an Owner makes an active ordinary collection publicly readable, naming the edition they see, it is public; if a newer edition exists, the change returns `conflict` and it stays private. (not built)
  Without it, a change that the Owner has not seen could become public. (for DC-P5)
- **DC-11** While an active ordinary collection is public, any reader may read, list, search and grep its current edition, and nothing else of it. (not built) (for DC-P5)
- **DC-12** When an Owner withdraws public reading, later public reads, adoptions and copies are refused, and no committed adoption or copy changes. (not built) (for DC-P5, DC-P7)

### Copies

- **DC-13** When an actor who may read an exact edition of an active ordinary collection copies it, a private ordinary collection exists whose first edition holds exactly that edition's documents under new identities, with the actor as its only Owner. (not built) (no reason found)
- **DC-14** A copy carries no history, members, visibility or manager of its source, and records its source and edition for its own members; that record grants nothing on the source. (not built) (for DC-P5)
- **DC-15** If the source is missing, private to the actor, retired or managed, copying returns `not_available`; if a public reader names an edition that is no longer current, `conflict`. (not built) (for DC-P5)
- **DC-126** A copy commits whole or not at all. (not built) (for DC-P3)

### Documents and their paths

- **DC-16** A document's identity is assigned by the server and does not depend on its path: a renamed document keeps it, and a document created at a path used before gets a new one. (for DC-P2)
- **DC-17** If a path is not in NFC or not well-formed, is empty, begins or ends with a slash, has an empty, `.` or `..` segment, or holds a backslash, a colon or a control character, the change returns `invalid_input`.
  Without it, two documents could have names that look the same, or a document one that no folder can show. (for DC-P8)
- **DC-128** A path is stored exactly as given; none is normalized, decoded or cut.
  Without it, a document would not be found under the name it was given. (for DC-P1)
- **DC-18** If the live paths after a batch would hold a duplicate, or a path that is also the folder of another, the batch returns `path_conflict`.
  Only the final set counts, so one batch may swap two paths.
  Without it, one name could mean two documents. (for DC-P8)
- **DC-103** `pathViolation` names the first rule of DC-17 and DC-86 that one path breaks, or none, without a database and as a change is judged.
  Without it, a proposal could be accepted and then fail to be published. (for DC-P12)
- **DC-19** A body is well-formed Unicode text without NUL, and is read back exactly as written, with its byte order mark, line ends and final newline. (for DC-P1)
- **DC-129** If a body is ill-formed or contains NUL, the change returns `invalid_input`.
  Without it, the text would be stored altered, or fail as if the database were broken. (for DC-P1)
- **DC-165** If a title, a label or a media type is not well-formed Unicode, or the account id of a membership holds NUL, the operation returns `invalid_input`. (not built)
  Without it, another character would be stored in its place, or the refusal would look like a broken database. (for DC-P1, DC-P12)

### Changing content

- **DC-20** A batch of changes (create, update, rename, remove, restore) commits as the next edition or not at all, and the result names the edition, each document version it opened and each document it removed. (for DC-P3, DC-P12)
- **DC-21** If a change names a version that is not its document's current one, the batch returns `conflict` and names the document. (for DC-P3)
- **DC-22** If the base edition a batch names is not the current one, the batch returns `conflict`. (for DC-P3)
- **DC-130** If a batch names no base edition and is not a single update, rename or removal without a new collection title, it returns `invalid_input`.
  Without it, a new document or title could be added to a state that its author never saw. (for DC-P3)
- **DC-23** A single update, rename or removal that names no base conflicts only on its own document: two such edits of different documents both commit. (no reason found)
- **DC-24** Every change of a document's body, path, title, media type or labels gives it a new version identity, also when it returns to an earlier content.
  Without it, an edit of an old version could pass for one of the current version. (for DC-P2, DC-P3)
- **DC-25** When a document is removed, its current version ends; earlier editions still hold it. (for DC-P2)
- **DC-26** When a removed document is restored, its last retained version, or a named one, opens as a new version at its old path or at the given one.
  Without it, a document that is brought back would pass for another one. (for DC-P2)
- **DC-131** If the document to restore is not removed, or the named version is unknown, the batch returns `conflict`. (for DC-P3)
- **DC-27** If two changes of a batch name one document, or the batch has no change, it returns `invalid_input`.
  Without it, nobody could say which of the two changes counts. (for DC-P3)
- **DC-28** When the changes of a batch alter no document and no title, it returns `no_op`: no edition is created, and the operation id is spent on that outcome.
  Without it, a change that did nothing would do something when it is sent again. (for DC-P4)

### Repeating an operation

- **DC-30** When an operation id arrives again with the same input, the operation returns its first outcome and has no new effect, also when the base it named is no longer current ([command identity](../../../docs/system/data-integrity.md#required-behavior)). (for DC-P4)
- **DC-105** If an operation id arrives again with a different input, the operation returns `operation_conflict`.
  Without it, a second change would be answered as done and never made. (for DC-P4)
- **DC-31** A repeat of anything but a creation (DC-161) is answered for the actor of the first call while they are a member, also after a demotion or the retirement; a former member receives `not_available`. (for DC-P4, DC-P5)
- **DC-161** If a creation is repeated by its creator, who is no longer a member, it returns `not_available`. (not built) (for DC-P5)

### Managed collections

- **DC-32** When a trusted consumer creates a managed collection, it is bound for good to the given manager scope, has a first edition and no members, and commits or rolls back with the consumer's transaction ([publication](../../../docs/product/storyteller/library-and-workbench.md#publication)). (for DC-P6)
- **DC-33** `prepareManagedEdition` checks a candidate against the exact base it must name, without a database, and returns `invalid_input` for an invalid one.
  Without it, whoever wrote the changes could not be told what to correct before the consumer commits its own. (for DC-P12)
- **DC-34** When a candidate is committed inside the consumer's transaction, it becomes the next edition and commits or rolls back with it; a candidate without any change creates an edition too. (for DC-P6)
- **DC-132** If the base of a candidate is not the current edition, committing returns `conflict`; if its scope is not the collection's, `not_available`. (for DC-P3, DC-P6)
- **DC-35** Every ordinary operation on a managed collection returns `not_available`. (for DC-P6)
- **DC-98** `managed.readCurrentEdition` returns the number, title and creation time of the current edition inside the consumer's transaction, or `not_available` when the collection is missing, not managed or of another scope.
  Without it, a publisher could not learn which state its changes start from. (for DC-P12)

### Forks

- **DC-36** When a trusted consumer forks an exact edition of a managed collection inside its own transaction, the fork reads exactly as the source up to that edition, with the same document, version and edition identities, and holds nothing later ([forks](../../../docs/product/story/continuity-and-history.md#forks)). (not built)
  Without it, a fork would know what happened after the edition it starts from. (for DC-P2)
- **DC-37** After a fork, a new edition of either collection never appears in the other's reads, history, search or grep. (not built) (for DC-P2, DC-P6)
- **DC-38** A fork commits whole with the consumer's transaction or not at all; a missing source edition returns `not_available`, and a repeated operation id the same fork. (not built) (for DC-P3)

### Exact reads

- **DC-39** If the edition a read names does not exist, the read returns `not_available`; it never answers from another edition. (for DC-P2)
- **DC-40** A listing returns the documents live at the edition in bytewise path order, a page at a time, with a continuation after the last path; a preview refuses an unreadable continuation with `invalid_cursor`. (for DC-P8, DC-P10)
- **DC-41** A document is read whole or as a UTF-16 range `[start, end)`, without an end up to the end of the document; a range out of bounds or through a surrogate pair returns `invalid_range`.
  Without it, a reader could get half a character or a silently shorter text. (for DC-P1)
- **DC-42** A document's history lists the versions that began at or before the named edition, newest first, a page at a time; for a document that is not in the collection it returns `not_available`.
  Without it, a wrong id would look like a document without a past. (for DC-P2)
- **DC-43** The changes of an edition list the documents whose version ended, began or was replaced at it, with both version ids and paths, a page at a time in document-id order.
  Without it, nobody could see what one edition changed, except by comparing two whole states. (for DC-P2)
- **DC-44** Given pairs of a document and a version, the metadata read returns the title and labels of each pair live at the named edition; any other pair is absent. (no reason found)
- **DC-45** Every document, version and hit a read returns carries its document id and version id, from the edition the read named. (for DC-P8)
- **DC-102** A consumer's listing can be narrowed to the paths that begin with a given text, taken literally, or to one exact path; a path without a live document lists nothing. (for DC-P8)

### Reads of members

- **DC-29** A member reads the number and title of the current edition. (no reason found)
- **DC-46** A member's read is admitted for a current member of an active collection, an Owner of a retired one and a public reader of the current edition (DC-11); everybody else receives `not_available`. (for DC-P5)
- **DC-92** A preview without an end stops at the window limit on a character boundary and returns the offset to continue from. (for DC-P10)

### Reads a consumer authorizes

- **DC-47** A consumer reads an exact edition inside a transaction in which its own authorization runs first, before any row of the collection is read ([adopted sources](../../../docs/system/identity-and-access.md#adopted-sources)); if that throws, nothing is read and its error reaches the caller. (for DC-P5)
- **DC-134** A consumer's read never asks for the source's members, visibility or retirement. (for DC-P7)
- **DC-135** A consumer's listing gives the digest of each document's text.
  Without it, a publisher could not see that a new document repeats the text of another, except by reading them all. (for DC-P12)
- **DC-164** The listing for members gives no digest.
  Without it, the browser, which accepts no field that the shape of the answer does not name, would refuse the whole list. (for DC-P8)
- **DC-99** A document's history runs inside the caller's transaction when it is given one.
  Without it, a caller could show a history that does not fit what it read beside it, because of a change in between. (for DC-P12)

### Catalogue

- **DC-48** The catalogue lists the active ordinary collections the actor can adopt now, `mine` for an Owner and `shared` for the other roles, each with its current edition and title, filtered by a part of the title, by title then id, a page at a time. (for DC-P8)
- **DC-163** The shapes of the routes accept a collection that is still at its first edition, 0, which holds no document. (not built)
  Without it, one collection without documents makes the whole list unreadable. (for DC-P8)
- **DC-113** A catalogue continuation is bound to the actor, scope and filter; an unreadable or foreign one returns `invalid_cursor`, and an invalid filter `invalid_query`.
  Without it, a page could leave out collections and nobody would know. (for DC-P8)
- **DC-49** The catalogue lists active public collections for discovery. (not built) (for DC-P8)

### Search

- **DC-50** A content search ranks the documents live at an exact edition by their lexical relevance to the query, by score, then path, then document id, a page at a time ([working from the sources](../../../docs/product/storyteller/memory-and-research.md#working-from-the-storys-sources)). (for DC-P8)
- **DC-114** Each hit of a content search carries its score, the 1-based line of its best match where one is found, and an excerpt of at most 200 UTF-16 code units from the piece of text that matched best: that line, as far as it lies in the piece, or, where none is found, the first line with words. (for DC-P8)
- **DC-51** A metadata search returns the documents live at an exact edition whose path, title or a label contains the query in the same letter case, in path then document-id order. (for DC-P8)
- **DC-52** A search answers for every retained edition with the same kind of result, whether or not its text is indexed.
  Without it, an old state would seem not to hold the words. (for DC-P8)
- **DC-53** If a query is empty, too long, contains NUL or has no positive term, the search returns `invalid_query`. (for DC-P10, DC-P12)
- **DC-115** A search continuation is bound to the edition, mode and query; an unreadable or foreign one returns `invalid_cursor`.
  Without it, a page could leave out hits and nobody would know. (for DC-P8)
- **DC-59** `rankWorkingBodies` scores a consumer's own texts as a content search does, and returns each score, best line and excerpt, so that both merge into one order. (no reason found)

### Grep

- **DC-54** Grep finds a literal text or a regular expression in the documents live at an exact edition, under an optional path, in path then document-id order. (no reason found)
- **DC-137** Each match names its document, version and path, its 1-based line, its 0-based UTF-16 column in that line and the requested context lines, within the caller's limits for each document and in total. (no reason found)
- **DC-55** If a pattern is too long or outside the accepted dialect, grep refuses it before reading a document.
  Without it, a pattern could be accepted that takes endless time. (for DC-P10)
- **DC-56** Matching runs off the calling thread and is bounded in time, so that no pattern blocks the process; a body the matcher cannot finish ends the grep as `incomplete`. (for DC-P10)

### Filesystem view for agent tools

- **DC-60** The view of an exact edition follows the agent framework's filesystem contract: read a file whole or in part, list a directory, test existence, read file and directory information.
  Its directories are those of the document paths. (no reason found)
- **DC-61** Every write through the view fails with a permission error.
  Without it, an agent could change a managed collection without the package that manages it. (for DC-P6)
- **DC-120** The view neither returns nor resolves a path of the host; a path that no document could have is not found.
  Without it, an agent could reach the files of the server. (for DC-P5)
- **DC-62** The view reports the document id of each body a read returns, from the same authorized read. (no reason found)

### Adoption

- **DC-63** When an actor with a current role on an active ordinary collection adopts an existing exact edition, admission returns that collection, edition and title inside the consumer's transaction ([adopted sources](../../../docs/system/identity-and-access.md#adopted-sources)). (for DC-P7)
- **DC-101** When a consumer adopts without naming an edition, admission returns the current one: a publication that races it is either the edition adopted or follows the consumer's commit.
  Without it, the consumer could take in another state than the one it recorded. (for DC-P7)
- **DC-64** If the collection is missing, private to the actor, retired or managed, or the edition does not exist, admission returns `not_available`. (for DC-P5)
- **DC-121** When an adopted edition has unindexed text within the ranking bounds of DC-89, admission indexes it; a larger one is searched on demand. (no reason found)
- **DC-65** When an authenticated public reader adopts, only the current edition is admitted; if the named one is no longer current, admission returns `conflict`. (not built) (for DC-P5)

### Erasure

- **DC-66** When a document version's content is erased, every read of that version and of every edition that holds it reports it as erased, substitutes nothing, and its search text is removed with it, so that no search or grep returns it ([erasure](../../../docs/system/privacy-and-data-lifecycle.md#erasure)). (not built) (for DC-P11)
- **DC-138** Erasure reaches every version and document of the collection with the identical body. (not built)
  Without it, the erased words would still be read in another document or version. (for DC-P11)
- **DC-139** After an erasure every other version stays readable byte for byte, also one stored as a difference from the erased body. (not built) (for DC-P1, DC-P11)
- **DC-140** If an erasure cannot complete, it changes nothing and can be repeated. (not built) (for DC-P3, DC-P11)
- **DC-162** When a collection is erased, none of its texts, titles, paths and labels, of any edition, is kept, nor who its members were; only an edition that something not itself erased has adopted is kept, whole, except for DC-169. (not built)
  Without it, a collection would outlive its account, or somebody else lose what they took in. (for DC-P7, DC-P11)
- **DC-169** A text that has to go because of the law or for safety is erased from every collection that holds it, also from copies, managed collections and editions that others have adopted. (not built)
  Without it, a text that nobody may keep would live on with others. (for DC-P11)
- **DC-166** What was erased does not come back: no repeated operation, no restored document (DC-26) and no later edition takes it over from an earlier one. (not built)
  Without it, an erased text would return with the next restored document. (for DC-P11)

### Public surface

- **DC-95** `@offscreen/document-collections` exports at runtime exactly `MAX_BATCH_BYTES`, `MAX_BATCH_CHANGES`, `MAX_WORKING_BODIES`, `createDocumentCollectionServices`, `decodePathCursor`, `encodePathCursor`, `pathSetCollision`, `pathViolation`, `prepareManagedEdition`, `rankingPrefix` and `windowUtf16`.
  Without it, a part of the inside could become something that other packages build on. (for DC-P12)
- **DC-125** The created services are exactly `collections`, `catalogue`, `writing`, `managed`, `adoption`, `reading`, `members`, `search`, `grep` and `mountEdition`.
  Without it, a package could read a text without anybody asking whether it may. (for DC-P5, DC-P12)
- **DC-96** `@offscreen/document-collections/schemas` exports at runtime exactly `DOCUMENT_LIMITS`, `collectionDocumentPageSchema`, `collectionDocumentSchema`, `collectionPageSchema`, `collectionsQuerySchema`, `documentRangeQuerySchema`, `documentSummarySchema`, `documentsQuerySchema` and `editionParamSchema`. (for DC-P12)
- **DC-97** `@offscreen/document-collections/db` exports at runtime exactly the tables under [Owned data](#owned-data), `COLLECTION_MODES`, `GRANT_ROLES`, `INDEXED_EDITION_MODES`, `OPERATION_ACTIONS` and `OPERATION_RESULT_KINDS`. (for DC-P12)

## Services

More than eight, in one package: its reads, writes, search and grep serve different callers in different transactions over the same tables, and the tables have one owner.
A statement no row names holds for the package as a whole.

| Service                    | Responsible for                                                                       | Statements                                                                         | May call                                     | Not its job                            |
| -------------------------- | ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | -------------------------------------------- | -------------------------------------- |
| `CollectionService`        | Creates, retires and restores collections and changes their memberships               | DC-1 to DC-4, DC-6 to DC-10, DC-12 to DC-15, DC-93, DC-104, DC-126, DC-161, DC-167 | none                                         | Changing documents                     |
| `CatalogueService`         | The collections an actor can adopt now                                                | DC-48, DC-49, DC-113, DC-163                                                       | none                                         | Admitting an adoption                  |
| `EditionWritingService`    | Turns one batch of changes into the next edition, for every writer                    | DC-16 to DC-28, DC-128 to DC-131, DC-165                                           | `DocumentTextService`                        | Deciding who a managed writer is       |
| `ManagedCollectionService` | The collections a trusted consumer publishes to                                       | DC-32 to DC-38, DC-98, DC-132                                                      | `CollectionService`, `EditionWritingService` | Membership of ordinary collections     |
| `AdoptionService`          | Pins an edition for a consumer                                                        | DC-63 to DC-65, DC-101, DC-121                                                     | `DocumentTextService`                        | Reading the adopted edition            |
| `EditionReadingService`    | A fixed edition in the caller's transaction: documents, history, changes and metadata | DC-39 to DC-45, DC-47, DC-99, DC-102, DC-134, DC-135                               | `DocumentTextService`                        | Admitting a member                     |
| `EditionFileService`       | A fixed edition as files and directories                                              | DC-60 to DC-62, DC-120                                                             | `DocumentTextService`                        | Opening a transaction or authorizing   |
| `MemberReadingService`     | What a member may see now: the current edition, documents, history and previews       | DC-11, DC-29, DC-46, DC-92, DC-164                                                 | `DocumentTextService`                        | A consumer's reads of a pinned edition |
| `SearchService`            | Ranked search, in a transaction it opens or the caller's                              | DC-50 to DC-53, DC-59, DC-114, DC-115                                              | `SnapshotService`, `DocumentTextService`     | Exact text search                      |
| `GrepService`              | Exact text search, with its bounded matchers and the one cap on workers per process   | DC-54 to DC-56, DC-137                                                             | `DocumentTextService`                        | Ranking                                |
| `DocumentTextService`      | Stores, reads and indexes the texts of documents                                      | DC-66, DC-76, DC-138 to DC-140, DC-142, DC-145, DC-162, DC-166, DC-169             | none                                         | Deciding who may read                  |
| `SnapshotService`          | One repeatable-read transaction for a read, tried again once when it cannot serialize | DC-77                                                                              | none                                         | What is read in it                     |

## Files

| Folder                        | Holds                                                                             | May import from                                                   |
| ----------------------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `./`                          | The public surface and the wiring                                                 | every folder                                                      |
| `db/`                         | The table declarations                                                            | none                                                              |
| `schemas/`                    | The browser-safe request shapes and limits                                        | none                                                              |
| `cursors/`                    | The payload of an opaque cursor                                                   | none                                                              |
| `lines/`                      | The matching lines of one body                                                    | none                                                              |
| `operations/`                 | What every operation shares: actor, refusals, digests, receipts and the root lock | `db/`                                                             |
| `versions/`                   | Editions and document versions as stored, and the shapes of reading them          | `db/`, `operations/`                                              |
| `texts/`                      | Document texts: stored, read back verified and indexed                            | `db/`, `versions/`, `operations/`, `schemas/`                     |
| `collections/`                | Collections, their memberships and lifecycle, and the catalogue                   | `db/`, `operations/`, `schemas/`, `cursors/`, `versions/`         |
| `collections/adoption/`       | Pinning an edition for a consumer                                                 | `db/`, `operations/`, `versions/`, `texts/`, `reading/search/`    |
| `writing/editions/`           | Changes to documents and the next edition they make                               | `db/`, `operations/`, `texts/`, `schemas/`                        |
| `writing/managed/`            | Collections a trusted consumer publishes to                                       | `db/`, `operations/`, `collections/`, `writing/editions/`         |
| `reading/editions/`           | Reading a fixed edition in the caller's transaction                               | `operations/`, `versions/`, `texts/`                              |
| `reading/files/`              | A fixed edition read as files and directories                                     | `versions/`, `texts/`, `writing/editions/`                        |
| `reading/members/`            | Reading as a current member                                                       | `db/`, `operations/`, `versions/`, `texts/`, `cursors/`           |
| `reading/search/`             | Ranked search                                                                     | `db/`, `operations/`, `versions/`, `texts/`, `lines/`, `cursors/` |
| `reading/grep/`               | Exact text search                                                                 | `db/`, `operations/`, `versions/`, `texts/`, `lines/`             |
| `adapters/mastra-filesystem/` | The read-only agent filesystem over one edition                                   | `reading/files/`, `versions/`, `operations/`                      |

| File                                                    | Its job                                                                                                                            | Must not hold                                                                                         |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `index.ts`                                              | The package's public surface                                                                                                       | Wiring (`document-collections.module.ts`)                                                             |
| `document-collections.module.ts`                        | The one factory, which connects the services, and the one worker client of the process                                             | Operations (the services)                                                                             |
| `db/index.ts`                                           | The `./db` export                                                                                                                  | Declarations (the table files)                                                                        |
| `db/columns.table.ts`                                   | Column types and checks the tables share                                                                                           | Tables (the other table files)                                                                        |
| `db/collection.table.ts`                                | Collection roots, grants and operation receipts                                                                                    | Editions (`db/edition.table.ts`)                                                                      |
| `db/edition.table.ts`                                   | Editions and indexed editions                                                                                                      | Document versions (`db/version.table.ts`)                                                             |
| `db/version.table.ts`                                   | Documents and their versions                                                                                                       | Search text (`db/search.table.ts`)                                                                    |
| `db/search.table.ts`                                    | Search text, chunks and the largest stored body                                                                                    | Version intervals (`db/version.table.ts`)                                                             |
| `schemas/index.ts`                                      | The `./schemas` export                                                                                                             | Route shapes (`schemas/collection-routes.schema.ts`)                                                  |
| `schemas/collection-routes.schema.ts`                   | The request and response shapes of the collection routes                                                                           | Write batch shapes (`writing/editions/changes.schema.ts`)                                             |
| `schemas/limits.types.ts`                               | The path, title and body limits of a document, also read in a browser                                                              | Batch limits (`writing/editions/batch.rules.ts`), the stored ceiling (`db/search.table.ts`)           |
| `operations/invalid-input.mapper.ts`                    | A schema error as the issues a refusal lists                                                                                       | Validation (`collections/collection.schema.ts`)                                                       |
| `operations/identifier.rules.ts`                        | Whether a text is a UUID, in any letter case                                                                                       | Checking a request shape (its schema file)                                                            |
| `operations/like-pattern.rules.ts`                      | The `LIKE` pattern that matches a text literally as a substring                                                                    | Running the query (the repository or mapper that asks)                                                |
| `cursors/cursor-payload.rules.ts`                       | The fields of one bounded base64url JSON cursor                                                                                    | What a cursor binds to (the rules file of each cursor)                                                |
| `operations/operation.types.ts`                         | The actor, the shared refusals, the locked root and the receipt shapes                                                             | Results of one operation, which stay with its feature                                                 |
| `operations/operation-digest.rules.ts`                  | The canonical digest of an operation's meaning                                                                                     | Replay decisions (`collections/owner-write.rules.ts` and `writing/editions/write-admission.rules.ts`) |
| `operations/operation-receipt.repository.ts`            | Reads and writes of operation receipts                                                                                             | Deciding what a receipt answers (the writing service)                                                 |
| `operations/collection-lock.repository.ts`              | The root lock and the current role read under it                                                                                   | A member read's shared lock (`reading/members/read-access.repository.ts`)                             |
| `operations/snapshot.service.ts`                        | `SnapshotService`: runs a read in one repeatable-read transaction, retried once on a serialization failure                         | Authorizing or reading (the calling service)                                                          |
| `operations/statement-timeout.rules.ts`                 | Whether a database error is a statement timeout                                                                                    | Setting the timeout (`reading/search/search.repository.ts`)                                           |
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
| `writing/editions/batch.rules.ts`                       | A batch validated, normalized and limited, or its issues                                                                           | Path rules (`writing/editions/path.rules.ts`)                                                         |
| `writing/editions/path.rules.ts`                        | Which paths and path sets are allowed                                                                                              | Applying changes (`writing/editions/edit-plan.rules.ts`)                                              |
| `writing/editions/changes.schema.ts`                    | The accepted shapes of a batch and a single edit                                                                                   | Cross-change checks (`writing/editions/batch.rules.ts`)                                               |
| `writing/editions/field.rules.ts`                       | The schema of one bounded text field (DC-86)                                                                                       | The batch shapes (`writing/editions/changes.schema.ts`)                                               |
| `writing/editions/changes.types.ts`                     | The shapes of a prepared batch and of the issues that refuse one                                                                   | The plan it becomes (`writing/editions/edit.types.ts`)                                                |
| `writing/editions/edit.types.ts`                        | The shapes of a write: plan, operation and result                                                                                  | Input shapes (`writing/editions/changes.schema.ts`)                                                   |
| `writing/managed/managed-collection.service.ts`         | `ManagedCollectionService`: creating, committing to and reading a manager's collection                                             | The edition commit (`writing/editions/edition-writing.service.ts`)                                    |
| `writing/managed/managed.repository.ts`                 | What a manager's read needs of a managed collection                                                                                | Creating the root (`collections/collection.service.ts`)                                               |
| `writing/managed/managed.schema.ts`                     | The accepted shapes of a manager and a creation                                                                                    | Batch shapes (`writing/editions/changes.schema.ts`)                                                   |
| `writing/managed/managed.types.ts`                      | The manager context, prepared edition and results                                                                                  | Validation (`writing/managed/managed-preparation.rules.ts`)                                           |
| `writing/managed/managed-preparation.rules.ts`          | A managed candidate validated and hashed without a database                                                                        | Committing it (`writing/managed/managed-collection.service.ts`)                                       |
| `reading/editions/edition-reading.service.ts`           | `EditionReadingService`: documents, paths, history, changes and metadata of one edition                                            | Member admission (`reading/members/member-reading.service.ts`)                                        |
| `reading/editions/history.rules.ts`                     | The history cursor                                                                                                                 | The query (`versions/document-version.repository.ts`)                                                 |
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
| `adapters/mastra-filesystem/edition-filesystem.tool.ts` | Mastra's read-only `WorkspaceFilesystem` over one edition: every read authorized in its own snapshot, every write refused          | The reads themselves (`reading/files/edition-file.service.ts`)                                        |

## Owned data

The columns are in [the table declarations](src/db/index.ts); the migrations are in [`tools/db-migrations`](../../../tools/db-migrations/README.md).

| Data                          | Kept until                                        | Erased by                       | Statements           |
| ----------------------------- | ------------------------------------------------- | ------------------------------- | -------------------- |
| `document_collection`         | It is erased                                      | [Nothing yet](#defects-to-fix)  | DC-68, DC-70, DC-162 |
| `collection_edition`          | Its collection goes                               | [Nothing yet](#defects-to-fix)  | DC-68, DC-70         |
| `collection_document`         | Its collection goes                               | [Nothing yet](#defects-to-fix)  | DC-69, DC-70         |
| `collection_document_version` | Its collection goes                               | [Nothing yet](#defects-to-fix)  | DC-66, DC-68, DC-69  |
| `collection_grant`            | The membership is revoked                         | `collections.revokeRole`        | DC-4                 |
| `collection_operation`        | Its collection goes                               | [Nothing yet](#defects-to-fix)  | DC-30, DC-72         |
| `collection_indexed_edition`  | Its collection goes                               | [Nothing yet](#defects-to-fix)  | DC-121               |
| `collection_search_text`      | No current or adopted edition needs it for search | The next change of the document | DC-145, DC-146       |
| `collection_search_chunk`     | Its search text goes                              | The next change of the document | DC-145, DC-146       |

- **DC-67** The package is the only writer of its tables, and the only unit that writes or erases its collections' bodies in [Text Versioning's store](../../foundation/text-versioning/REQUIREMENTS.md#stored-texts), under the collection as their scope. (inspection)
  Without it, another package could change what this one promises to keep. (for DC-P12)
- **DC-142** When a body identical to a live one of the collection is written, that one is used again and no second one is stored. (no reason found)
- **DC-145** The search text is a derived index of committed bodies: it can be rebuilt from them, and decides neither what a read finds, nor who may read, nor where a text comes from.
  Without it, a stale copy could stand for the document. (for DC-P1, DC-P5)
- **DC-146** Text is answered from the search index only when it hashes to the digest of the body. (for DC-P1)
- **DC-68** The edition numbers of a collection follow one another from 0; a committed edition, version or body never changes, and the end of a version is set once. (for DC-P2)
- **DC-69** At every edition each live path and each document has at most one live version, and the body of every version is a stored text of the same collection; the database enforces it.
  Without it, one mistake in the code could leave two documents in the place of one. (for DC-P2)
- **DC-70** Collections, editions, documents, versions and bodies are kept for the life of the collection; only an erasure (DC-66, DC-162) removes content. (inspection) (for DC-P2)
- **DC-154** The database role of the applications can neither delete a stored body nor change it, except by erasure ([TV-37, TV-38](../../foundation/text-versioning/REQUIREMENTS.md#owned-data)). (for DC-P2)
- **DC-71** Another unit may hold a foreign key to a collection, to an exact edition and to a document; every other read and write goes through this package. (inspection)
  Without it, a package could read past the question who may. (for DC-P5)
- **DC-72** The record of an operation holds its actor, action, digest of the input and outcome, never a text. (inspection) (for DC-P5)

## Invariants

- **DC-73** Every operation is admitted inside its own transaction, in exactly one way: by a current role, as a public read (DC-11), as an Owner's look at a retired collection (DC-9), by the matching manager scope, by the consumer's own authorization (DC-47), or for an administrator who names an Owner (DC-167). (for DC-P5)
- **DC-143** A missing collection and one the actor may not see give the same answer, `not_available`. (for DC-P5)
- **DC-144** A path, id, edition, continuation or mounted view grants nothing. (for DC-P5)
- **DC-74** A change of membership or visibility holds for every operation admitted after it commits; one already admitted may complete. (for DC-P5)
- **DC-75** Concurrent writes to one collection behave as if they came one after the other: none is lost or overwritten, and one with a stale version or base is refused. (for DC-P3)
- **DC-76** Every read verifies the digest of every body it returns; a missing or corrupt body fails the operation with an integrity error, and is neither reported as `not_available` nor replaced. (for DC-P1)
- **DC-77** A search, a grep and each read of a file see one consistent state of the edition.
  Without it, a hit could vanish because somebody saved a change during the search. (for DC-P2, DC-P8)
- **DC-78** A search or grep that could not examine its whole scope says `incomplete`, and what it still returns is admitted, named, ordered and continued as in a complete one.
  A limit the caller chose is not incompleteness. (for DC-P8, DC-P10)
- **DC-79** A committed adoption reads its exact edition for good, whatever is later edited, revoked, hidden or retired at the source, unless it had to go for the law or for safety (DC-169). (for DC-P7)
- **DC-148** A retirement or revocation either precedes the admission of an adoption or follows the consumer's commit.
  Without it, material could be taken in after the right to it had ended. (for DC-P5, DC-P7)
- **DC-80** A write is reported only after it commits; a caller who does not know whether it did repeats the operation id and receives the committed outcome or a first execution, never a second edition. (for DC-P4)
- **DC-152** A committed edition survives a restart of the process and of the database ([durability](../../../docs/system/durability-and-recovery.md)). (inspection) (for DC-P2)
- **DC-81** If decoding capacity is exhausted, the operation fails with [Text Versioning's busy error](../../foundation/text-versioning/REQUIREMENTS.md#required-behavior) and changes nothing.
  Without it, a busy moment would leave half a change, or look like a damaged text. (for DC-P1, DC-P3)
- **DC-82** No call to a network, an object store or another outside service happens inside a write transaction. (inspection)
  Without it, an effect outside would remain of a change that was taken back. (for DC-P3)
- **DC-83** Refusals and the package's own errors name fields, rules and identifiers, never the text of a document. (for DC-P5)
- **DC-159** A continuation that stands in the address of a request holds no title, path or other written text. (not built)
  Without it, the words of a private collection stand in the address of a request. (for DC-P5)
- **DC-149** Each issue of an `invalid_input`, other than of an edition (DC-171), begins with its field, with `(input)` for the input as a whole, or with `manager` for the manager a trusted caller names. (for DC-P12)
- **DC-171** Each issue of an `invalid_input` of a batch, a single edit or a prepared managed edition is data: a `ChangeRefusalReason` of a closed list, with the change's place in the batch and the part, where it concerns one. (for DC-P12)

## Bounds

- **DC-150** **Limit:** a request over a limit is refused before any effect, or a retrieval ends as `incomplete`; nothing is cut without saying so. (for DC-P10)
- **DC-84** **Limit:** a body that is written has at most `DOCUMENT_LIMITS.bodyBytes` bytes in UTF-8.
  A document that large, however it is written, is answered in less than a browser reads ([web-http](../../web/http/REQUIREMENTS.md), WH-22). (for DC-P10)
- **DC-170** A body of up to `MAX_STORED_BODY_BYTES` that is already stored, written when more was admitted, is read, searched, versioned and adopted as any other.
  Without it, lowering DC-84 would make stored documents unreadable. (for DC-P1)
- **DC-85** **Limit:** a batch, ordinary or managed, holds at most `MAX_BATCH_CHANGES` changes and `MAX_BATCH_BYTES` of bodies. (for DC-P10)
- **DC-86** **Limit:** paths, titles, media types and labels stay within `DOCUMENT_LIMITS` and the bounds of the change schema. (for DC-P10)
- **DC-87** **Limit:** a preview returns at most `MAX_WINDOW_UNITS` of text. (for DC-P10)
- **DC-151** **Limit:** a page of the catalogue, of documents, of history, of changes or of search hits holds at most `MAX_PAGE` items. (for DC-P10)
- **DC-155** A page limit is rounded down and is at least 1; a page without one holds 50 collections of the catalogue, and `MAX_PAGE` items of anything else. (no reason found)
- **DC-156** **Limit:** one read of metadata names at most 5,000 documents. (for DC-P10)
- **DC-88** **Limit:** a search query and a grep pattern have at most 1,000 UTF-16 units and a title filter 200. (for DC-P10)
- **DC-89** **Limit:** one ranked search ends within its time budget and ranks at most `MAX_WORKING_BODIES` and `MAX_WORKING_TOTAL_BYTES` of unindexed or working text. (for DC-P10)
- **DC-90** **Limit:** one grep examines at most `MAX_SCAN_BYTES` of bodies and ends by the caller's deadline. (for DC-P10)
- **DC-93** **Limit:** a copy holds at most `MAX_COPY_DOCUMENTS` documents; copying a larger edition returns `too_large`. (not built) (for DC-P10)

| Policy value                | Value                                                      | Serves         |
| --------------------------- | ---------------------------------------------------------- | -------------- |
| `DOCUMENT_LIMITS.bodyBytes` | 512 KiB                                                    | DC-84          |
| `MAX_STORED_BODY_BYTES`     | 8 MiB                                                      | DC-170         |
| `MAX_BATCH_CHANGES`         | 256                                                        | DC-85          |
| `MAX_BATCH_BYTES`           | 8 MiB                                                      | DC-85          |
| Path                        | 320 UTF-16 units, 1,024 UTF-8 bytes, 16 segments           | DC-86          |
| Title, media type, labels   | 200 characters, 255 characters, 32 labels of 64 characters | DC-86          |
| `MAX_WINDOW_UNITS`          | 32,768 UTF-16 units                                        | DC-87          |
| `MAX_PAGE`                  | 100                                                        | DC-151, DC-155 |
| `DEFAULT_SEARCH_TIMEOUT_MS` | 10 s                                                       | DC-89          |
| `MAX_WORKING_BODIES`        | 500                                                        | DC-89, DC-121  |
| `MAX_WORKING_TOTAL_BYTES`   | 64 MiB                                                     | DC-89, DC-121  |
| `MAX_SCAN_BYTES`            | 64 MiB                                                     | DC-90          |
| `MAX_COPY_DOCUMENTS`        | 5,000                                                      | DC-93          |

## Best effort

- **DC-91** The order of a content search is the same each time, but no degree of relevance is promised: a phrase that crosses two ranked pieces of a text may not rank, while grep still finds it. (inspection)
  Without it, a phrase that was not found could be taken for one that is not there. (for DC-P8)

## Concerns

| Concern                   | Answer                                                                                                           |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Authorization             | DC-5, DC-46, DC-47, DC-73, DC-74, DC-143, DC-144                                                                 |
| Untrusted input           | DC-2, DC-17, DC-53, DC-55, DC-56, DC-113, DC-115, DC-120, DC-129, DC-149, DC-165, DC-171                         |
| Secrets and personal data | DC-72, DC-83, DC-159                                                                                             |
| Concurrent calls          | DC-23, DC-75, DC-77, DC-101, DC-148                                                                              |
| Repetition and retry      | DC-30, DC-31, DC-80, DC-105, DC-161                                                                              |
| A dependency fails        | DC-47, DC-76, DC-80, DC-81, DC-152                                                                               |
| Atomicity                 | DC-20, DC-32, DC-34, DC-122                                                                                      |
| Retention and erasure     | DC-66, DC-70, DC-138 to DC-140, DC-154, DC-162, DC-166, DC-168, DC-169 and the [open questions](#open-questions) |
| Telemetry                 | None: the package logs nothing. A bounded answer says so (DC-78), and the database package traces queries.       |
| Paid or external calls    | None: it calls only its database, and its own worker threads.                                                    |

## Not required

- Encoding of texts, chains of differences and the storage of bodies: [Text Versioning](../../foundation/text-versioning/REQUIREMENTS.md). Transactions: [db](../../foundation/db/REQUIREMENTS.md).
- What a document means, who is shown it, private working files, deciding when to fork, running agents and money: [Story Play](../../domain/story-play/REQUIREMENTS.md), [Stories](../../domain/stories/REQUIREMENTS.md), [Agents](../../ai/agents/REQUIREMENTS.md) and [Usage](../../commerce/usage/REQUIREMENTS.md).
- Writing by agents: they write only private working files of the package that runs them (today [Story Play](../../domain/story-play/REQUIREMENTS.md)), which reach a collection only through managed publication.
- HTTP routes and UI: the apps and web packages. A product route for ordinary writes is the API's.
- Access to single documents or folders, grants to groups, domains or links, staff bypass other than DC-167, nested collections, empty folders, branches and merges, upstream synchronization, storage in Git, a separate search service, semantic retrieval and text differences between versions.
- Backup and restore: [durability and recovery](../../../docs/system/durability-and-recovery.md).

## Open questions

### Defects to fix

Here a page above this set, or a promise of it, says one thing and the build does another. The target is settled; only the way there is open.

- **Defect:** nothing here can be erased. When an account is deleted, its collections, managed ones too, stay for good, in every old version, with their names and in the search index. Target: 30 days after the deletion they are [really deleted](../../../docs/product/policies/privacy-and-data.md#when-an-account-is-deleted), and what is shared with others stays for them. [Text Versioning](../../foundation/text-versioning/REQUIREMENTS.md#stored-texts) can already erase all texts of one collection (TV-35). Titles, paths, labels, members and search texts have no such way, and the applications' database role may not remove titles and paths. Decides: the tech lead, how, and which package asks for it. Waits: DC-P11, DC-66, DC-138 to DC-140, DC-162, DC-166, DC-168.
- **Defect:** a collection that holds no document yet makes a page of the list unreadable: the list names it at edition 0, which the shape of the answer does not allow, so the browser refuses the whole page that names it. Looking inside it is refused as well. No screen can make such a collection yet. Decides: the tech lead, how. Waits: DC-P8, DC-163.
- **Defect:** the continuation of the catalogue holds the title of the last collection, and that of a preview the path of the last document, in a form that anybody can read back. Both stand in the address of a request, and [derived identifiers never hold private text](../../../docs/system/privacy-and-data-lifecycle.md#invariants). Target: they hold an id, as the list of a story's documents does ([Story Play](../../domain/story-play/REQUIREMENTS.md), SP-96). Decides: the tech lead, how. Waits: DC-P5, DC-159.
- **Defect:** some work grows without a limit, although [no request is served by an unbounded read](../../../docs/system/performance-and-capacity.md#invariants). Every edit and every publication reads the entries of all live documents, and nothing limits how many a collection holds. A page of the catalogue groups the editions of all collections of everybody. The view lists a folder whole. Decides: the tech lead, the limit and how. Waits: DC-P10.
- **Defect:** a person who created a collection, and is no longer a member, still gets it named as theirs when the creation is sent again. A [replay checks authority first](../../../docs/system/data-integrity.md#required-behavior). They learn only an id that they had, and can read nothing with it. Decides: the tech lead, how. Waits: DC-P5, DC-161.
- **Defect:** a title, a label or a media type that holds half a character is accepted, and the database stores another character in its place; an account id with a NUL character fails as an error of the database. A path, a text and a search refuse both. Decides: the tech lead, how. Waits: DC-P1, DC-165.
- **Defect:** DC-167 lets an administrator give a private collection a new Owner too, so an operator could make themselves its Owner and read it. Target: only a collection that is shared or public, with or without an Owner ([Admin](../../domain/admin/REQUIREMENTS.md#changing-an-allowance-or-a-freeze), AD-33). Nothing of it is built. Decides: the tech lead, the wording. Waits: DC-P5, DC-167.

### Questions for the owner

Who may ask for an erasure, and how the request is checked, is open [for the whole system](../../../docs/system/privacy-and-data-lifecycle.md#not-required). Until that is decided, nobody may invoke one.

- **Needs clarification:** which scope and design of this package are justified? It is large, only tests make, fill or share an ordinary collection, and the Storyteller's search misses documents (#241). The owner decided on two packages (#243), that nothing of ordinary collections is removed for being unused before a product page exists (#242), and that numbered editions and all-or-nothing saving with a conflict check are worth keeping. Decides: the owner, on a capability map from the tech lead. Waits: DC-P1 ([#193](https://github.com/DenisSkulovic/offscreen-rpg/issues/193)).
- **Needs clarification:** which retrieval interfaces are justified? The owner decided to replace grep by an exact-word search without patterns, offered to the Storyteller as a tool, that says when it stopped early and can later serve passages (#268), before the split (#243), and to remove `mountEdition`, `rankWorkingBodies` as an offered method and `readVersionMetadata`; none of this is built. Open is the search by path, title or label (`mode: 'metadata'`), which has no caller; recommended: remove it. Decides: the owner. Waits: DC-44, DC-54, DC-59, DC-60, DC-62, DC-137 ([#194](https://github.com/DenisSkulovic/offscreen-rpg/issues/194)).
- **Needs clarification:** which editing and lifecycle features of collections does the product need? Ordinary writes have no product route, the Library uses no labels and only one media type, and nothing reads the date of `collection_document`, a table that serves only a foreign key. The product page of #242 decides what people may do, and nothing goes before that only because it is unused. Decides: the owner. Waits: DC-1, DC-13, DC-23, DC-48, DC-63, DC-104, DC-128 ([#196](https://github.com/DenisSkulovic/offscreen-rpg/issues/196)).

### For the tech lead to find out

- **Needs clarification:** what may a person do with a collection of their own? The owner wants people to make, fill, share, publish and copy collections, but no product page describes any of it, and no screen or route writes one. So nothing above this set says why a collection can be copied, or edited by two people at once, or why a member asks for the current edition by itself. The record of where [imported material](../../../docs/product/storyteller/library-and-workbench.md) came from is in no set either. Recommended: write the product page before the first of these gets a screen, and give these statements their reasons from it. Decides: the tech lead proposes the page, the owner approves it. Waits: DC-13, DC-23, DC-29.
- **Needs clarification:** how many documents may a collection hold before an edit meets the [transaction limit](../../foundation/db/REQUIREMENTS.md) of 60 s (DB-76)? A batch of 256 documents and 8 MiB took 3.0 s in an empty collection and 6.2 s in one that held 1,024, measured once on PostgreSQL 18 on a shared developer machine. By extrapolation the limit is met near 30,000 documents, and a statement limit may be met earlier. Past that point every such edit fails and changes nothing. Adopting an old edition with up to 64 MiB not yet indexed is estimated at 24 s here, and on a slower machine it could always be too long. Decides: the tech lead, with the limit of the defect on unbounded work. Waits: DC-P10.
- **Needs clarification:** what goes wrong without these three? One stored text for two identical documents saves space. A page limit is rounded instead of refused, with 50 or 100 as the usual page. Indexing at adoption makes later searches faster, and without it they still find the same. Nobody was found who relies on any of them. Decides: the tech lead. Waits: DC-121, DC-142, DC-155.
- **Needs clarification:** how fast are a search, an edit and an adoption, and how long does an adoption hold up everybody else who uses that collection? Nothing was measured, and taking in a large collection indexes up to 64 MiB of it while the others wait. Decides: the tech lead, with a measurement at the [design load](../../../docs/system/performance-and-capacity.md#design-load). Waits: an objective under Bounds.
- **Needs clarification:** are search and indexing proportionate to the workload, once it is known what a search must find (#241)? The trigram index serves only grep, the text of each current document is kept twice beside two indexes, and nothing was measured. Rows marked `on-demand` are acted on by nothing, yet they stop a later adoption from indexing that edition even when it would fit. Decides: the tech lead. Waits: DC-P10, DC-50, DC-59, DC-89, DC-91, DC-114, DC-121 ([#195](https://github.com/DenisSkulovic/offscreen-rpg/issues/195)).
