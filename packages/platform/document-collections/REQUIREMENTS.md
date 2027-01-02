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
- **DC-P11** **What must go is gone.** An erased text is gone from every version and every search and does not come back, and what was not erased stays whole. A whole collection can be erased, except up to the newest edition that somebody has adopted, and what is kept goes when nobody adopts it; other erasing is not built yet.
  For: [erasure reaches every copy](../../../docs/system/privacy-and-data-lifecycle.md#erasure), [when an account is deleted](../../../docs/product/policies/privacy-and-data.md#when-an-account-is-deleted).
- **DC-P12** **One store for every package.** Every server-side package keeps, reads and searches documents through the operations of this one, inside its own transaction where it needs that, and none sees the inside. It can check a change before making it, and a refusal says what was wrong.
  For: [one authority per fact](../../../docs/system/data-integrity.md#invariants), [Stories](../../domain/stories/REQUIREMENTS.md), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-62, SP-81), [the API](../../../apps/api/REQUIREMENTS.md).

## Interface

### Offers

| Name                                                                                                                          | Kind      | Statements                                                       |
| ----------------------------------------------------------------------------------------------------------------------------- | --------- | ---------------------------------------------------------------- |
| `createDocumentCollectionServices`, `DocumentCollectionServices`                                                              | function  | DC-125                                                           |
| `collections`: `createCollection`, `setRole`, `revokeRole`, `retireCollection`, `restoreCollection`, `leaveSharedCollections` | methods   | DC-1 to DC-9, DC-104, DC-105, DC-161, DC-165, DC-167, DC-168     |
| `erasure.eraseCollection`: for a trusted consumer                                                                             | method    | DC-162, DC-166, DC-181, DC-182, DC-187                           |
| `erasure.eraseContent`: for a trusted consumer that keeps referring to the collection                                         | method    | DC-182, DC-191                                                   |
| `ownCollections.eraseOwnCollections`: for a trusted consumer                                                                  | method    | DC-192 to DC-195                                                 |
| `catalogue.listCollections`                                                                                                   | method    | DC-48, DC-113, DC-159, DC-163                                    |
| `writing`: `applyBatch`, `editDocument`                                                                                       | methods   | DC-16 to DC-28, DC-128 to DC-131, DC-165                         |
| `managed`: `createCollection`, `commitEdition`, `readCurrentEdition`; `prepareManagedEdition`                                 | methods   | DC-30, DC-32 to DC-38, DC-98, DC-132                             |
| `adoption`: `requireAdoptableEdition`, `adoptCurrentEdition`, `giveBackAdoptions`                                             | methods   | DC-63 to DC-65, DC-101, DC-121, DC-185, DC-186, DC-188 to DC-190 |
| `reading`: `readDocumentAt`, `listDocumentsAt`, `listDocumentsByPathAt`                                                       | methods   | DC-39 to DC-41, DC-47, DC-102, DC-135                            |
| `reading`: `readDocumentHistory`, `readEditionChanges`, `readVersionMetadata`                                                 | methods   | DC-42 to DC-45, DC-47, DC-99                                     |
| `members`: `readCurrentEdition`, `listDocuments`, `readDocument`, `listDocumentHistory`, the two previews                     | methods   | DC-29, DC-40 to DC-42, DC-46, DC-92, DC-159, DC-164              |
| `search`: `searchDocuments`, `searchDocumentsAt`, `rankWorkingBodies`; `rankingPrefix`, `MAX_WORKING_BODIES`                  | methods   | DC-50 to DC-53, DC-59, DC-114, DC-115                            |
| `readQuery`, `matchText`: how a search compares words, for texts another package holds                                        | functions | DC-179, DC-180                                                   |
| `grep`: `grepEdition`, `boundedMatch`                                                                                         | methods   | DC-39, DC-54 to DC-56, DC-137                                    |
| `mountEdition`: a read-only filesystem over one edition                                                                       | function  | DC-60 to DC-62, DC-120                                           |
| `pathViolation`, `pathSetCollision`, `MAX_BATCH_CHANGES`, `MAX_BATCH_BYTES`                                                   | functions | DC-85, DC-103                                                    |
| `ChangeIssue`, `ChangeRefusalReason`: why a change is refused                                                                 | types     | DC-171                                                           |
| `windowUtf16`, `encodePathCursor`, `decodePathCursor`                                                                         | functions | DC-40, DC-92                                                     |
| `./schemas`: the request and response shapes of the collection routes, `DOCUMENT_LIMITS`                                      | schemas   | DC-84, DC-86, DC-96, DC-163, DC-164                              |
| `./db`: the ten tables and their value lists                                                                                  | tables    | DC-71, DC-97                                                     |

### Errors

Every refusal changes nothing (DC-122).

| Error                                              | Means                                                                                   | What changed                              | Statements                 |
| -------------------------------------------------- | --------------------------------------------------------------------------------------- | ----------------------------------------- | -------------------------- |
| `not_available`                                    | It is missing, or the caller may not know that it exists                                | Nothing                                   | DC-31, DC-35, DC-39, DC-46 |
| `forbidden`                                        | The member's role does not allow it                                                     | Nothing                                   | DC-6, DC-8                 |
| `retired`                                          | The collection is retired                                                               | Nothing                                   | DC-9                       |
| `last_owner`                                       | The collection would lose its last Owner                                                | Nothing                                   | DC-7                       |
| `invalid_input` with issues                        | A field is outside its bounds                                                           | Nothing                                   | DC-2, DC-17, DC-19, DC-83  |
| `conflict` with its reason                         | A base, a version or a removal is no longer as the caller believed                      | Nothing                                   | DC-21, DC-22, DC-26, DC-34 |
| `path_conflict` with the collision                 | Two live paths would collide                                                            | Nothing                                   | DC-18                      |
| `operation_conflict`                               | The operation id belongs to another input                                               | Nothing                                   | DC-105                     |
| `in_use`                                           | Another package still refers to something that an erasure or a giving back would delete | Nothing                                   | DC-182, DC-189, DC-195     |
| `too_large`                                        | The edition to copy is larger than a copy may be                                        | Nothing                                   | DC-93                      |
| `invalid_query`, `invalid_cursor`, `invalid_range` | A read cannot be understood                                                             | Nothing                                   | DC-41, DC-53, DC-113       |
| `invalid_bodies`                                   | The working texts to rank are outside their bounds                                      | Nothing                                   | DC-89                      |
| `incomplete` beside a result                       | A bound ended the search or grep before its whole scope                                 | Nothing: a read                           | DC-78                      |
| A grep pattern's error                             | Grep refuses the pattern                                                                | Nothing                                   | DC-55                      |
| `BoundedMatchStopped`                              | A matcher the caller holds reached its bound                                            | Nothing                                   | DC-56                      |
| Text Versioning's integrity error                  | A stored body is missing or corrupt                                                     | Nothing                                   | DC-76                      |
| Text Versioning's busy error                       | Decoding capacity is exhausted                                                          | Nothing                                   | DC-81                      |
| The database's own error                           | A statement or the connection failed                                                    | Unknown when the commit's answer was lost | DC-80                      |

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
- **DC-5** Every member reads every retained edition; Owners and Editors change content; only Owners change membership, visibility and lifecycle, except for DC-167 and DC-168. (for DC-P5)
- **DC-6** If a member who is not an Owner changes a membership or retires or restores the collection, or a Reader edits content, the operation returns `forbidden`. (for DC-P5)
- **DC-7** If demoting or revoking an Owner would leave the collection without one, the operation returns `last_owner`.
  Without it, one wrong step would leave a collection that nobody can manage; the deletion of an account is another case (DC-168). (for DC-P5)
- **DC-168** A deleted account leaves every collection that is public or has another member, retired ones too.
  Each stays, also without an Owner, and the others keep the roles they had.
  A call leaves at most `MAX_LEFT_PER_CALL`, and says whether more remain and how many are its alone.
  Without it, leaving would take from others what they share. (for DC-P5)
- **DC-167** When an administrator gives an ordinary collection a new Owner, also one without any or a retired one, that account becomes an Owner, and its editions, other members and visibility stay as they were. (not built)
  Without it, nobody could manage a collection again whose Owner has left. (for DC-P5)

### Retirement

- **DC-8** When an Owner retires an active ordinary collection or restores a retired one, its editions, members and visibility stay as they were; doing either again returns `unchanged`.
  Without it, taking a collection out of use would be a deletion. (for DC-P2, DC-P5)
- **DC-9** While a collection is retired, its Owners read every retained edition, and edits and membership changes, except for DC-167 and DC-168, return `retired`.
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

- **DC-50** A content search returns the documents live at an exact edition that hold at least one word of the query: those that hold more of its different words first, wherever in the document they stand, then by the lexical relevance of their best piece, then path, then document id, a page at a time ([working from the sources](../../../docs/product/storyteller/memory-and-research.md#working-from-the-storys-sources)). (for DC-P8)
- **DC-172** A word, in a query or a text, is a run of letters and digits without regard to letter case, and runs joined by `.`, `/` or `@` with no space are one word. (for DC-P8)
- **DC-174** A word of a query of 3 characters or more finds every word that begins with it, and a shorter one only itself.
  Without the limit, one letter would find nearly every text at the cost of reading all of them. (for DC-P8, DC-P10)
- **DC-177** A one-letter ending after an apostrophe, as the `s` of `Mira's`, is not a word of a query.
  Without it, a name with an ending would also find every text that holds such an ending. (for DC-P8)
- **DC-178** A word of digits only is also found where a hyphen stands directly before it, as `03` in `2024-03-05`. (for DC-P8)
- **DC-175** No character of a query is read as an operator. (for DC-P8, DC-P10)
- **DC-173** No word is reduced to a stem, so a form that differs before the end of the query's word, as `мечей` from `меча`, is not found. (inspection)
  Without saying so, a word that was not found could be taken for one that is not there. (for DC-P8)
- **DC-176** In a language written without spaces between words, as Chinese, Japanese or Thai, a whole run of letters is one word, of which only the start is found. (inspection) (for DC-P8)
- **DC-114** Each hit of a content search carries its score and an excerpt of at most 200 UTF-16 code units: the first line of its best piece that holds the most words of the query, with its 1-based number, or else the first line with words, without one. (for DC-P8)
- **DC-51** A metadata search returns the documents live at an exact edition whose path, title or a label contains the query in the same letter case, in path then document-id order. (for DC-P8)
- **DC-52** A search answers for every retained edition with the same kind of result, whether or not its text is indexed.
  Without it, an old state would seem not to hold the words. (for DC-P8)
- **DC-53** If a query is empty, too long, contains NUL or holds no word, or a content query holds more different words than DC-88 allows, the search returns `invalid_query`. (for DC-P10, DC-P12)
- **DC-115** A search continuation is bound to the edition, mode and query; an unreadable or foreign one returns `invalid_cursor`.
  Without it, a page could leave out hits and nobody would know. (for DC-P8)
- **DC-59** `rankWorkingBodies` scores a consumer's own texts as a content search does, and returns each score, best line and excerpt, so that both merge into one order. (no reason found)
- **DC-179** `readQuery` gives the different words of a query, or the reason of DC-53 for which a content search would refuse it. (for DC-P12)
- **DC-180** `matchText` gives how many of these words a text holds, compared as DC-172 to DC-178 say, and of its first line with the most: its start, how many it holds and where the first stands.
  Without it, another package would compare words in its own way, and one query would find different things. (for DC-P8, DC-P12)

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
- **DC-185** An admission records, with the consumer's transaction, the adopter that the consumer names.
  One edition can have several adopters, and one that adopts it again is recorded once.
  Without it, nobody could tell whether an edition is still held. (for DC-P7, DC-P11)
- **DC-186** When a consumer gives back the adoptions of one adopter, their records go and those of every other stay.
  A call gives back at most `MAX_GIVEN_BACK_PER_CALL` and says whether more remain; a repeat succeeds.
  The consumer never does both for one adopter at once.
  Without it, a collection adopted once could never be erased. (for DC-P11)

### Erasure

- **DC-66** When a document version's content is erased, every read of that version and of every edition that holds it reports it as erased, substitutes nothing, and its search text is removed with it, so that no search or grep returns it ([erasure](../../../docs/system/privacy-and-data-lifecycle.md#erasure)). (not built) (for DC-P11)
- **DC-138** Erasure reaches every version and document of the collection with the identical body. (not built)
  Without it, the erased words would still be read in another document or version. (for DC-P11)
- **DC-139** After an erasure every other version stays readable byte for byte, also one stored as a difference from the erased body. (not built) (for DC-P1, DC-P11)
- **DC-140** If an erasure cannot complete, it changes nothing and can be repeated. (not built) (for DC-P3, DC-P11)
- **DC-162** When a collection that nobody holds an adoption of or refers to is erased, none of its texts, titles, paths and labels, of any edition, is kept, nor who its members were.
  Without it, a collection would outlive its account. (for DC-P11)
- **DC-181** When a collection with an adopted edition is erased, everything up to its newest adopted edition is kept, read and searched as before, except for DC-169; everything later goes, and a version that ended later has no end.
  Without it, a story would break, or work nobody uses would stay. (for DC-P7, DC-P11)
- **DC-187** Of an erased collection that is kept in part, nothing beside the words of its kept editions tells who created it, was a member or changed it, not even a digest.
  Without it, somebody else's need would keep a person's name. (for DC-P11)
- **DC-188** When an adoption of an erased collection is given back, what lies after the newest edition still adopted goes in the same transaction, and with the last adoption the whole collection.
  Without it, words would stay that nobody reads and nobody can ask to erase. (for DC-P11)
- **DC-189** While another package refers to something that would then go, giving back returns `in_use` and gives nothing back.
  Without it, somebody would lose what they use. (for DC-P7)
- **DC-190** Giving back refuses, with an error and no effect, a transaction at any isolation but `READ COMMITTED`.
  Without it, two last adopters who give back at once could each see the other's record, and the words would stay for good. (for DC-P11)
- **DC-191** When a consumer that refers to a collection erases its content, in its own transaction, everything goes that an erasure of the collection takes away, and the collection stays as a bare identity.
  Erasing again succeeds.
  Without it, the consumer's record would keep the words for good, or would refer to nothing. (for DC-P7, DC-P11)
- **DC-182** While another package refers to something that an erasure would delete, it returns `in_use` and changes nothing; a consumer's transaction goes on.
  An adoption at the same time either comes first, and its edition is kept, or finds nothing.
  Without it, somebody would lose what they use. (for DC-P6, DC-P7)
- **DC-169** A text that has to go because of the law or for safety is erased from every collection that holds it, also from copies, managed collections and editions that others have adopted. (not built)
  Without it, a text that nobody may keep would live on with others. (for DC-P11)
- **DC-166** Nothing of an erased collection comes back: every later or repeated operation that names it returns `not_available`, except a consumer's read of a kept edition (DC-47), and erasing it again succeeds.
  Without it, an erased text would return with a request that is sent again. (for DC-P11)
- **DC-192** When a consumer erases a deleted account's collections, every private one whose only member it is, retired ones too, is erased (DC-162, DC-181), and every other stays as it is.
  It asks no right: the consumer decides which account is gone, for good.
  Without it, what only that account could read would stay. (for DC-P11)
- **DC-193** Each of these collections is erased in a transaction of its own, and only if, under its lock, it is still private and the account still its only member.
  Without it, somebody who was made a member, or a publication, while the erasure ran would lose what they may use. (for DC-P5, DC-P11)
- **DC-194** A call erases at most as many as the consumer names: none below one, never more than `MAX_ERASED_PER_CALL`, that many when none is named.
  It says whether more remain.
  A consumer calls until none remain, or stops at `in_use`: the rest wait while it is referred to.
  Without it, no run could end in time. (for DC-P10, DC-P11)
- **DC-195** While another package refers to something that such an erasure would delete (DC-182), the call ends there with `in_use`: that collection stays unchanged, and those erased before it stay erased.
  Without it, the consumer would take the account's collections for gone while one still stands. (for DC-P7, DC-P11)
- **DC-183** A text that is erased while its collection stays does not come back: no restored document (DC-26) and no later edition takes it over from an earlier one. (not built)
  Without it, an erased text would return with the next restored document. (for DC-P11)

### Public surface

- **DC-95** `@offscreen/document-collections` exports at runtime exactly `MAX_BATCH_BYTES`, `MAX_BATCH_CHANGES`, `MAX_WORKING_BODIES`, `createDocumentCollectionServices`, `decodePathCursor`, `encodePathCursor`, `pathSetCollision`, `pathViolation`, `matchText`, `prepareManagedEdition`, `rankingPrefix`, `readQuery` and `windowUtf16`.
  Without it, a part of the inside could become something that other packages build on. (for DC-P12)
- **DC-125** The created services are exactly `collections`, `catalogue`, `writing`, `managed`, `adoption`, `erasure`, `ownCollections`, `reading`, `members`, `search`, `grep` and `mountEdition`.
  Without it, a package could read a text without anybody asking whether it may. (for DC-P5, DC-P12)
- **DC-96** `@offscreen/document-collections/schemas` exports at runtime exactly `DOCUMENT_LIMITS`, `collectionDocumentPageSchema`, `collectionDocumentSchema`, `collectionPageSchema`, `collectionsQuerySchema`, `documentRangeQuerySchema`, `documentSummarySchema`, `documentsQuerySchema` and `editionParamSchema`. (for DC-P12)
- **DC-97** `@offscreen/document-collections/db` exports at runtime exactly the tables under [Owned data](#owned-data), `COLLECTION_MODES`, `GRANT_ROLES`, `INDEXED_EDITION_MODES`, `OPERATION_ACTIONS` and `OPERATION_RESULT_KINDS`. (for DC-P12)

## Services

More than eight, in one package: its reads, writes, search and grep serve different callers in different transactions over the same tables, and the tables have one owner.
A statement no row names holds for the package as a whole.

| Service                       | Responsible for                                                                       | Statements                                                                                 | May call                                          | Not its job                                                    |
| ----------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------- | -------------------------------------------------------------- |
| `CollectionService`           | Creates, retires and restores collections and changes their memberships               | DC-1 to DC-4, DC-6 to DC-10, DC-12 to DC-15, DC-93, DC-104, DC-126, DC-161, DC-167, DC-168 | none                                              | Changing documents                                             |
| `CatalogueService`            | The collections an actor can adopt now                                                | DC-48, DC-49, DC-113, DC-163                                                               | none                                              | Admitting an adoption                                          |
| `EditionWritingService`       | Turns one batch of changes into the next edition, for every writer                    | DC-16 to DC-28, DC-128 to DC-131, DC-165                                                   | `DocumentTextService`                             | Deciding who a managed writer is                               |
| `ManagedCollectionService`    | The collections a trusted consumer publishes to                                       | DC-32 to DC-38, DC-98, DC-132                                                              | `CollectionService`, `EditionWritingService`      | Membership of ordinary collections                             |
| `CollectionErasureService`    | Erases a collection, keeping what others have adopted of it                           | DC-162, DC-166, DC-181, DC-182, DC-184, DC-187, DC-191                                     | none                                              | Deciding which collection goes, and who may ask                |
| `OwnCollectionErasureService` | Which collections are one account's alone, and hands each to the erasure              | DC-192 to DC-195                                                                           | `CollectionErasureService`                        | Deciding which account is gone, and how a collection is erased |
| `AdoptionService`             | Pins an edition for a consumer, and records and gives back who did                    | DC-63 to DC-65, DC-101, DC-121, DC-185, DC-186, DC-188 to DC-190                           | `DocumentTextService`, `CollectionErasureService` | Reading the adopted edition                                    |
| `EditionReadingService`       | A fixed edition in the caller's transaction: documents, history, changes and metadata | DC-39 to DC-45, DC-47, DC-99, DC-102, DC-134, DC-135                                       | `DocumentTextService`                             | Admitting a member                                             |
| `EditionFileService`          | A fixed edition as files and directories                                              | DC-60 to DC-62, DC-120                                                                     | `DocumentTextService`                             | Opening a transaction or authorizing                           |
| `MemberReadingService`        | What a member may see now: the current edition, documents, history and previews       | DC-11, DC-29, DC-46, DC-92, DC-164                                                         | `DocumentTextService`                             | A consumer's reads of a pinned edition                         |
| `SearchService`               | Ranked search, in a transaction it opens or the caller's                              | DC-50 to DC-53, DC-59, DC-114, DC-115                                                      | `SnapshotService`, `DocumentTextService`          | Exact text search                                              |
| `GrepService`                 | Exact text search, with its bounded matchers and the one cap on workers per process   | DC-54 to DC-56, DC-137                                                                     | `DocumentTextService`                             | Ranking                                                        |
| `DocumentTextService`         | Stores, reads and indexes the texts of documents                                      | DC-66, DC-76, DC-138 to DC-140, DC-142, DC-145, DC-169, DC-183                             | none                                              | Deciding who may read                                          |
| `SnapshotService`             | One repeatable-read transaction for a read, tried again once when it cannot serialize | DC-77                                                                                      | none                                              | What is read in it                                             |

## Folders

| Folder                        | Holds                                                                                          | May import from                                                            |
| ----------------------------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `./`                          | The public surface and the wiring                                                              | every folder                                                               |
| `db/`                         | The table declarations                                                                         | none                                                                       |
| `schemas/`                    | The browser-safe request shapes and limits                                                     | none                                                                       |
| `cursors/`                    | The payload of an opaque cursor                                                                | none                                                                       |
| `lines/`                      | The matching lines of one body                                                                 | none                                                                       |
| `operations/`                 | What every operation shares: actor, refusals, digests, receipts and the root lock              | `db/`                                                                      |
| `versions/`                   | Editions and document versions as stored, and the shapes of reading them                       | `db/`, `operations/`                                                       |
| `texts/`                      | Document texts: stored, read back verified and indexed                                         | `db/`, `versions/`, `operations/`, `schemas/`                              |
| `collections/`                | Collections, their memberships and lifecycle, the catalogue, and which are one account's alone | `db/`, `operations/`, `schemas/`, `cursors/`, `versions/`, `erasure/`      |
| `collections/adoption/`       | Pinning an edition for a consumer, and giving it back                                          | `db/`, `operations/`, `versions/`, `texts/`, `reading/search/`, `erasure/` |
| `erasure/`                    | Erasing a whole collection                                                                     | `db/`, `operations/`                                                       |
| `writing/editions/`           | Changes to documents and the next edition they make                                            | `db/`, `operations/`, `texts/`, `schemas/`                                 |
| `writing/managed/`            | Collections a trusted consumer publishes to                                                    | `db/`, `operations/`, `collections/`, `writing/editions/`                  |
| `reading/editions/`           | Reading a fixed edition in the caller's transaction                                            | `operations/`, `versions/`, `texts/`                                       |
| `reading/files/`              | A fixed edition read as files and directories                                                  | `versions/`, `texts/`, `writing/editions/`                                 |
| `reading/members/`            | Reading as a current member                                                                    | `db/`, `operations/`, `versions/`, `texts/`, `cursors/`                    |
| `reading/search/`             | Ranked search                                                                                  | `db/`, `operations/`, `versions/`, `texts/`, `lines/`, `cursors/`          |
| `reading/grep/`               | Exact text search                                                                              | `db/`, `operations/`, `versions/`, `texts/`, `lines/`                      |
| `adapters/mastra-filesystem/` | The read-only agent filesystem over one edition                                                | `reading/files/`, `versions/`, `operations/`                               |

## Owned data

The columns are in [the table declarations](src/db/index.ts); the migrations are in [`tools/db-migrations`](../../../tools/db-migrations/README.md).

| Data                                                         | Kept until                                                               | Erased by                                                                                                         | Statements                           |
| ------------------------------------------------------------ | ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| `document_collection`                                        | It is erased with nothing adopted; `erasure.eraseContent` keeps it, bare | `erasure.eraseCollection`, `adoption.giveBackAdoptions`                                                           | DC-68, DC-70, DC-162, DC-187, DC-191 |
| `collection_edition`                                         | An erasure does not keep it                                              | `erasure.eraseCollection`, `erasure.eraseContent`, `adoption.giveBackAdoptions`                                   | DC-68, DC-70, DC-181                 |
| `collection_document`                                        | An erasure keeps none of its versions                                    | `erasure.eraseCollection`, `erasure.eraseContent`, `adoption.giveBackAdoptions`                                   | DC-69, DC-70                         |
| `collection_document_version`                                | An erasure does not keep it                                              | `erasure.eraseCollection`, `erasure.eraseContent`, `adoption.giveBackAdoptions`                                   | DC-66, DC-68, DC-69                  |
| `collection_grant`                                           | The membership is revoked                                                | `collections.revokeRole`, `collections.leaveSharedCollections`, `erasure.eraseCollection`, `erasure.eraseContent` | DC-4, DC-168                         |
| `collection_operation`                                       | Its collection is erased                                                 | `erasure.eraseCollection`, `erasure.eraseContent`                                                                 | DC-30, DC-72                         |
| `collection_indexed_edition`                                 | An erasure does not keep its edition                                     | `erasure.eraseCollection`, `erasure.eraseContent`, `adoption.giveBackAdoptions`                                   | DC-121                               |
| `collection_adoption`: the edition and the id of its adopter | The adopter gives it back                                                | `adoption.giveBackAdoptions`                                                                                      | DC-185, DC-186                       |
| `collection_search_text`                                     | No current or adopted edition needs it for search                        | The next change of the document, `erasure.eraseCollection`, `erasure.eraseContent`, `adoption.giveBackAdoptions`  | DC-145, DC-146                       |
| `collection_search_chunk`                                    | Its search text goes                                                     | The next change of the document, `erasure.eraseCollection`, `erasure.eraseContent`, `adoption.giveBackAdoptions`  | DC-145, DC-146                       |

- **DC-67** The package is the only writer of its tables, and the only unit that writes or erases its collections' bodies in [Text Versioning's store](../../foundation/text-versioning/REQUIREMENTS.md#stored-texts), under the collection as their scope. (inspection)
  Without it, another package could change what this one promises to keep. (for DC-P12)
- **DC-142** When a body identical to a live one of the collection is written, that one is used again and no second one is stored. (no reason found)
- **DC-145** The search text is a derived index of committed bodies: it can be rebuilt from them, and decides neither what a read finds, nor who may read, nor where a text comes from.
  Without it, a stale copy could stand for the document. (for DC-P1, DC-P5)
- **DC-146** Text is answered from the search index only when it hashes to the digest of the body. (for DC-P1)
- **DC-68** The edition numbers of a collection follow one another from 0; a committed edition, version or body never changes, and the end of a version is set once.
  An erasure takes away the end set by an edition that goes (DC-181), and, only in an erased collection, an edition's link to its operation. (for DC-P2)
- **DC-69** At every edition each live path and each document has at most one live version, and the body of every version is a stored text of the same collection; the database enforces it.
  Without it, one mistake in the code could leave two documents in the place of one. (for DC-P2)
- **DC-70** Collections, editions, documents, versions and bodies are kept for the life of the collection; only an erasure (DC-66, DC-162, DC-181, DC-188, DC-191) removes content. (inspection) (for DC-P2)
- **DC-154** The database role of the applications can neither delete a stored body nor change it, except by erasure ([TV-37, TV-38](../../foundation/text-versioning/REQUIREMENTS.md#owned-data)). (for DC-P2)
- **DC-184** The database lets an edition, document, version, operation record, pin or collection be deleted only when the collection is marked as erased.
  It never lets go of an edition, pin or version beginning up to the newest adopted edition, nor takes the mark back.
  Without it, one mistake in the code could delete history. (for DC-P2)
- **DC-71** Another unit may hold a foreign key to a collection, to an exact edition and to a document; every other read and write goes through this package. (inspection)
  Without it, a package could read past the question who may. (for DC-P5)
- **DC-72** The record of an operation holds its actor, action, digest of the input and outcome, never a text. (inspection) (for DC-P5)

## Invariants

- **DC-73** Every operation is admitted in its own transaction, in exactly one way: by a current role, public reading (DC-11), an Owner's look at a retired collection (DC-9), the manager scope, a consumer's authorization (DC-47), an administrator naming an Owner (DC-167), a deleted account leaving (DC-168), or a consumer's erasure or giving back (DC-162, DC-181, DC-186, DC-191, DC-192). (for DC-P5)
- **DC-143** A missing collection and one the actor may not see give the same answer, `not_available`. (for DC-P5)
- **DC-144** A path, id, edition, continuation or mounted view grants nothing. (for DC-P5)
- **DC-74** A change of membership or visibility holds for every operation admitted after it commits; one already admitted may complete. (for DC-P5)
- **DC-75** Concurrent writes to one collection behave as if they came one after the other: none is lost or overwritten, and one with a stale version or base is refused. (for DC-P3)
- **DC-76** Every read verifies the digest of every body it returns; a missing or corrupt body fails the operation with an integrity error, and is neither reported as `not_available` nor replaced. (for DC-P1)
- **DC-77** A search, a grep and each read of a file see one consistent state of the edition.
  Without it, a hit could vanish because somebody saved a change during the search. (for DC-P2, DC-P8)
- **DC-78** A search or grep that could not examine its whole scope says `incomplete`, and what it still returns is admitted, named, ordered and continued as in a complete one.
  A limit the caller chose is not incompleteness. (for DC-P8, DC-P10)
- **DC-79** A committed adoption that has not been given back reads its exact edition, whatever is later edited, revoked, hidden, retired or erased at the source, unless it had to go for the law or for safety (DC-169). (for DC-P7)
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
- **DC-88** **Limit:** a search query and a grep pattern have at most 1,000 UTF-16 units, a title filter 200, and a content query at most 32 different words. (for DC-P10)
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
| `MAX_LEFT_PER_CALL`         | 100                                                        | DC-168         |
| `MAX_ERASED_PER_CALL`       | 100                                                        | DC-194         |
| `MAX_GIVEN_BACK_PER_CALL`   | 10                                                         | DC-186         |

## Best effort

- **DC-91** The order of a content search is the same each time, but no degree of relevance is promised: every word counts alike, however common, and neither the order of words nor their nearness is weighed. (inspection)
  Without it, the first hits could be taken for the only ones that matter. (for DC-P8)

## Concerns

| Concern                   | Answer                                                                                                                                               |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Authorization             | DC-5, DC-46, DC-47, DC-73, DC-74, DC-143, DC-144                                                                                                     |
| Untrusted input           | DC-2, DC-17, DC-53, DC-55, DC-56, DC-113, DC-115, DC-120, DC-129, DC-149, DC-165, DC-171                                                             |
| Secrets and personal data | DC-72, DC-83, DC-159                                                                                                                                 |
| Concurrent calls          | DC-23, DC-75, DC-77, DC-101, DC-148, DC-182, DC-190, DC-193                                                                                          |
| Repetition and retry      | DC-30, DC-31, DC-80, DC-105, DC-161                                                                                                                  |
| A dependency fails        | DC-47, DC-76, DC-80, DC-81, DC-152                                                                                                                   |
| Atomicity                 | DC-20, DC-32, DC-34, DC-122                                                                                                                          |
| Retention and erasure     | DC-66, DC-70, DC-138 to DC-140, DC-154, DC-162, DC-166, DC-168, DC-169, DC-181 to DC-190, DC-192 to DC-195 and the [open questions](#open-questions) |
| Telemetry                 | None: the package logs nothing. A bounded answer says so (DC-78), and the database package traces queries.                                           |
| Paid or external calls    | None: it calls only its database, and its own worker threads.                                                                                        |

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

- **Defect:** an account's deletion erases nothing here. Its collections, managed ones too, stay for good, in every old version, with their names and in the search index. Target: 30 days after the deletion they are [really deleted](../../../docs/product/policies/privacy-and-data.md#when-an-account-is-deleted), and what is shared with others stays for them. A whole collection can be erased, keeping only what others have adopted of it (DC-162, DC-181), members can be taken out of the collections that others also use (DC-168), and the private collections whose sole member is the account can be erased (DC-192); nothing calls any of them. An erased story keeps its adoptions ([Stories](../../domain/stories/REQUIREMENTS.md#erasure), STY-85). Decides: the tech lead, how, and which package asks for it. Waits: DC-P11, DC-66, DC-138 to DC-140, DC-183.
- **Defect:** a collection that holds no document yet makes a page of the list unreadable: the list names it at edition 0, which the shape of the answer does not allow, so the browser refuses the whole page that names it. Looking inside it is refused as well. No screen can make such a collection yet. Decides: the tech lead, how. Waits: DC-P8, DC-163.
- **Defect:** the continuation of the catalogue holds the title of the last collection, and that of a preview the path of the last document, in a form that anybody can read back. Both stand in the address of a request, and [derived identifiers never hold private text](../../../docs/system/privacy-and-data-lifecycle.md#invariants). Target: they hold an id, as the list of a story's documents does ([Story Play](../../domain/story-play/REQUIREMENTS.md), SP-96). Decides: the tech lead, how. Waits: DC-P5, DC-159.
- **Defect:** some work grows without a limit, although [no request is served by an unbounded read](../../../docs/system/performance-and-capacity.md#invariants). Every edit and every publication reads the entries of all live documents, and nothing limits how many a collection holds. A page of the catalogue reads and sorts every collection of the one who asks, and nothing limits how many that is. The view lists a folder whole. Decides: the tech lead, the limit and how. Waits: DC-P10.
- **Defect:** a person who created a collection, and is no longer a member, still gets it named as theirs when the creation is sent again. A [replay checks authority first](../../../docs/system/data-integrity.md#required-behavior). They learn only an id that they had, and can read nothing with it. After the collection was erased, the creation sent again makes a new, empty one. Decides: the tech lead, how. Waits: DC-P5, DC-161.
- **Defect:** a title, a label or a media type that holds half a character is accepted, and the database stores another character in its place; an account id with a NUL character fails as an error of the database. A path, a text and a search refuse both. Decides: the tech lead, how. Waits: DC-P1, DC-165.
- **Defect:** DC-167 lets an administrator give a private collection a new Owner too, so an operator could make themselves its Owner and read it. Target: only a collection that is shared or public, with or without an Owner ([Admin](../../domain/admin/REQUIREMENTS.md#changing-an-allowance-or-a-freeze), AD-33). Nothing of it is built. Decides: the tech lead, the wording. Waits: DC-P5, DC-167.

### Questions for the owner

Who may ask for an erasure, and how the request is checked, is open [for the whole system](../../../docs/system/privacy-and-data-lifecycle.md#not-required). Until that is decided, nobody may invoke one.

- **Needs clarification:** which scope and design of this package are justified? It is large, only tests make, fill or share an ordinary collection. The owner decided on two packages (#243), that nothing of ordinary collections is removed for being unused before a product page exists (#242), and that numbered editions and all-or-nothing saving with a conflict check are worth keeping. Decides: the owner, on a capability map from the tech lead. Waits: DC-P1 ([#193](https://github.com/DenisSkulovic/offscreen-rpg/issues/193)).
- **Needs clarification:** which retrieval interfaces are justified? The owner decided to replace grep by an exact-word search without patterns, offered to the Storyteller as a tool, that says when it stopped early and can later serve passages (#268), before the split (#243), and to remove `mountEdition`, `rankWorkingBodies` as an offered method and `readVersionMetadata`; none of this is built. Open is the search by path, title or label (`mode: 'metadata'`), which has no caller; recommended: remove it. Decides: the owner. Waits: DC-44, DC-54, DC-59, DC-60, DC-62, DC-137 ([#194](https://github.com/DenisSkulovic/offscreen-rpg/issues/194)).
- **Needs clarification:** which editing and lifecycle features of collections does the product need? Ordinary writes have no product route, the Library uses no labels and only one media type, and nothing reads the date of `collection_document`, a table that serves only a foreign key. The product page of #242 decides what people may do, and nothing goes before that only because it is unused. Decides: the owner. Waits: DC-1, DC-13, DC-23, DC-48, DC-63, DC-104, DC-128 ([#196](https://github.com/DenisSkulovic/offscreen-rpg/issues/196)).

### For the tech lead to find out

- **Needs clarification:** what may a person do with a collection of their own? The owner wants people to make, fill, share, publish and copy collections, but no product page describes any of it, and no screen or route writes one. So nothing above this set says why a collection can be copied, or edited by two people at once, or why a member asks for the current edition by itself. The record of where [imported material](../../../docs/product/storyteller/library-and-workbench.md) came from is in no set either. Recommended: write the product page before the first of these gets a screen, and give these statements their reasons from it. Decides: the tech lead proposes the page, the owner approves it. Waits: DC-13, DC-23, DC-29.
- **Needs clarification:** how many documents may a collection hold before an edit meets the [transaction limit](../../foundation/db/REQUIREMENTS.md) of 60 s (DB-76)? A batch of 256 documents and 8 MiB took 3.0 s in an empty collection and 6.2 s in one that held 1,024, measured once on PostgreSQL 18 on a shared developer machine. By extrapolation the limit is met near 30,000 documents, and a statement limit may be met earlier. Past that point every such edit fails and changes nothing. Adopting an old edition with up to 64 MiB not yet indexed is estimated at 24 s here, and on a slower machine it could always be too long. Giving back erases up to 10 collections at once (DC-186), which was not measured. Decides: the tech lead, with the limit of the defect on unbounded work. Waits: DC-P10.
- **Needs clarification:** what goes wrong without these three? One stored text for two identical documents saves space. A page limit is rounded instead of refused, with 50 or 100 as the usual page. Indexing at adoption makes later searches faster, and without it they still find the same. Nobody was found who relies on any of them. Decides: the tech lead. Waits: DC-121, DC-142, DC-155.
- **Needs clarification:** how fast are a search, an edit and an adoption, and how long does an adoption hold up everybody else who uses that collection? Nothing was measured, and taking in a large collection indexes up to 64 MiB of it while the others wait. Decides: the tech lead, with a measurement at the [design load](../../../docs/system/performance-and-capacity.md#design-load). Waits: an objective under Bounds.
- **Needs clarification:** are search and indexing proportionate to the workload, for what a search finds (DC-50, DC-172)? The trigram index serves only grep, the text of each current document is kept twice beside two indexes, and nothing was measured. Rows marked `on-demand` are acted on by nothing, yet they stop a later adoption from indexing that edition even when it would fit. Decides: the tech lead. Waits: DC-P10, DC-50, DC-59, DC-89, DC-91, DC-114, DC-121 ([#195](https://github.com/DenisSkulovic/offscreen-rpg/issues/195)).
