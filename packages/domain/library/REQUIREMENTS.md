# packages/domain/library requirements

- **ID prefix:** `LIB`
- **Kind:** server package
- **Owns:** reading a Library, a story's or a referenced collection of notes, as it stood at an edition.
- **Does not own:** documents, editions and their stored texts ([Document Collections](../../platform/document-collections/REQUIREMENTS.md)); who may read, which edition a reader is at and the documents at hand ([Story Play](../story-play/REQUIREMENTS.md)); HTTP ([API](../../../apps/api/REQUIREMENTS.md)); screens ([Library Web](../../web/library/REQUIREMENTS.md)).

## Purpose

Library reads the documents of one edition of a [Library](../../../docs/product/storyteller/library-and-workbench.md), so that everyone who reads it gets the same answer.
Consumers: `@offscreen/story-play` (participants' reads, the Storyteller's reads, the check of a proposal, development inspection).

## Promises

- **LIB-P1** **A Library is read as it stood.** A read of an edition gives what the Library held then, however it has changed since.
  For: [history is immutable](../../../docs/product/story/continuity-and-history.md#invariants), [what participants see](../../../docs/product/storyteller/library-and-workbench.md#what-participants-see), [Story Play](../story-play/REQUIREMENTS.md) (SP-55, SP-96).
- **LIB-P2** **A read tells nothing about what the edition did not hold.** Somebody who names a document that was not there learns nothing about it.
  For: [who sees a story](../../../docs/product/policies/privacy-and-data.md#who-sees-a-story), [Story Play](../story-play/REQUIREMENTS.md) (SP-99, SP-306).
- **LIB-P3** **What is held never passes for absent.** A caller gets everything an edition holds, or is told that it could not be read.
  For: [publication](../../../docs/product/storyteller/library-and-workbench.md#publication), [Story Play](../story-play/REQUIREMENTS.md) (SP-62, SP-278).

## Interface

### Offers

| Name                                                                         | Kind     | Statements     |
| ---------------------------------------------------------------------------- | -------- | -------------- |
| `createLibraryServices`, `LibraryServices`                                   | function | LIB-14         |
| `reading.listPage`, `reading.listLive`                                       | methods  | LIB-4 to LIB-8 |
| `reading.readVersion`, `findEditionVersions`                                 | methods  | LIB-9, LIB-10  |
| `reading.findDocument`, `reading.readText`                                   | methods  | LIB-11, LIB-12 |
| `reading.readChanges`                                                        | method   | LIB-13         |
| `chooseVersion`: the version a read asks for                                 | function | LIB-9          |
| `allowRead`: passes Document Collections' check                              | function | LIB-3          |
| `LibraryReading`: what is read of an edition                                 | type     | LIB-14         |
| `LiveDocument`, `PublishedChange`, `PublishedChanges`: what the reads answer | types    | LIB-7, LIB-13  |

### Errors

| Error                                  | Means                                              | What changed    | Statements    |
| -------------------------------------- | -------------------------------------------------- | --------------- | ------------- |
| `invalid_cursor`                       | The cursor names no document the list shows        | Nothing: a read | LIB-6         |
| `not_available`, or no answer          | The edition or the document is not there           | Nothing: a read | LIB-8, LIB-10 |
| `the story Library edition is missing` | All live documents were asked of a missing edition | Nothing: a read | LIB-8         |

### Configuration

None: the package reads no setting; what it reads arrives with each call.

## Required behavior

### Reading an edition

- **LIB-1** A read answers for the edition the caller names: nothing saved later, and nothing removed by then, is part of it. (for LIB-P1)
- **LIB-2** Every read runs in the transaction its caller gives it, and the package opens none. (inspection)
  Without it, the reads of one operation could see two states. (for LIB-P1)
- **LIB-3** The package checks no right to read: it tells Document Collections that the read is authorized, because its caller has decided who may read before it asks.
  Without it, the right to read would be decided in two places, which could disagree. (for LIB-P2)

### Listing documents

- **LIB-4** The documents of an edition are listed by path in pages, each with its id, path and version id, and while more remain a page names the cursor the next one starts after. (for LIB-P1, LIB-P3)
- **LIB-5** The cursor of the document list is the id of the last document it showed, and nothing that anybody wrote.
  It is a place, not a right: at another edition of the Library, the list goes on after that document as it stands there.
  Without it, a written name would stand in an address. (for LIB-P2)
- **LIB-6** A cursor that names no document the list shows at the edition is answered `invalid_cursor`, with the same answer whether it is malformed, unknown, another Library's or not there yet.
  Without it, the answer would tell that another Library has such a document. (for LIB-P2)
- **LIB-7** All live documents of an edition are given by path, however many there are, each with its id, version id and the digest of its text. (for LIB-P3)
- **LIB-8** If the edition is not there, a page of its documents is answered `not_available`, and the read of all live documents fails: neither is answered as an empty Library. (for LIB-P3)

### Reading a document

- **LIB-9** A document is read by its id at the newest version it had by the edition, or at an earlier one that is named.
  A later version, and a document the Library had not held by then, are answered as none. (for LIB-P1, LIB-P2)
- **LIB-10** The versions of a document up to the edition are all given, oldest first; of a document or an edition that is not there, none are. (for LIB-P1, LIB-P3)
- **LIB-11** The document at an exact path as of the edition is found, or none where no document is there. (for LIB-P1)
- **LIB-12** The text at an exact path as of the edition is given; no document there and a text that cannot be read are answered apart. (for LIB-P3)

### Reading changes

- **LIB-13** The documents one edition changed are read in pages: for each its id, whether it was added, removed or replaced, and its path before and after, never its text; an edition that is not there has none. (for LIB-P1)

### What the package gives out

- **LIB-14** `@offscreen/library` exports at runtime exactly `allowRead`, `chooseVersion` and `createLibraryServices`, which gives the service `reading` over the Document Collections reads it is given. (for LIB-P1)

## Services

Library is one service ([what this section is](../../../.agents/rules/service-structure.md#the-service-list)).

| Service                             | Responsible for                           | Statements                     | May call | Not its job                                    |
| ----------------------------------- | ----------------------------------------- | ------------------------------ | -------- | ---------------------------------------------- |
| `LibraryReadingService` (not built) | Reads a Library as it stood at an edition | LIB-1, LIB-4 to LIB-13, LIB-15 | none     | Who may read, and which edition a reader is at |

These statements hold for the package as a whole: LIB-2 and LIB-16 (what every read does), LIB-3 (the rules it exports) and LIB-14 (the public surface).

## Files

Library is exactly these files ([what this section is](../../../.agents/rules/service-structure.md#the-file-list)).

| Folder     | Holds                       | May import from |
| ---------- | --------------------------- | --------------- |
| `reading/` | The reads of one edition    | none            |
| `./`       | The public entry and wiring | every folder    |

| File                                             | Its job                                                                                                         | Must not hold                                                    |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `index.ts` (not built)                           | The public surface of the package (LIB-14).                                                                     | Any logic                                                        |
| `library.module.ts` (not built)                  | Creates the package's services over the Document Collections reads it is given.                                 | Creating Document Collections (the application that wires it)    |
| `reading/library-reading.service.ts` (not built) | `LibraryReadingService`: the pages, documents, versions, texts and changes of an edition.                       | Which edition a reader is at (Story Play)                        |
| `reading/library-reading.rules.ts` (not built)   | The version a read asks for, whether a version is live at an edition, a page of changes and the pass of a read. | Reading anything (`reading/library-reading.service.ts`)          |
| `reading/library-reading.types.ts` (not built)   | Declares what is read of Document Collections and what the reads answer.                                        | Shapes a browser parses (Story Play's `schemas/reads.schema.ts`) |

## Owned data

None: the package has no table; the documents belong to Document Collections.

## Invariants

- **LIB-16** No read writes or removes anything. (inspection) (for LIB-P1)

## Bounds

- **LIB-15** **Limit:** a page of the document list and a page of changes each hold at most 50 documents. (for LIB-P3)

## Best effort

None: every read gives its whole answer or says that it cannot.

## Concerns

| Concern                   | Answer                                                      |
| ------------------------- | ----------------------------------------------------------- |
| Authorization             | LIB-3                                                       |
| Untrusted input           | LIB-6, LIB-9                                                |
| Secrets and personal data | LIB-5, LIB-13                                               |
| Concurrent calls          | LIB-2                                                       |
| Repetition and retry      | None: a read repeated at the same edition answers the same. |
| A dependency fails        | LIB-8, LIB-12                                               |
| Atomicity                 | None: nothing is written.                                   |
| Retention and erasure     | None: the package stores nothing.                           |
| Telemetry                 | None: the package records nothing.                          |
| Paid or external calls    | None: it calls only Document Collections, in the database.  |

## Not required

- Deciding who may read, and at which edition: [Story Play](../story-play/REQUIREMENTS.md).
- Storing documents, editions and texts: [Document Collections](../../platform/document-collections/REQUIREMENTS.md).
- Searching documents: [Document Collections](../../platform/document-collections/REQUIREMENTS.md).

## Open questions

None: no statement waits for a decision.
