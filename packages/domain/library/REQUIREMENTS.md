# packages/domain/library requirements

- **ID prefix:** `LIB`
- **Kind:** server package
- **Owns:** reading a Library, a story's or a referenced collection of notes, as it stood at an edition, checking and saving proposed changes to one, and the Storyteller's tools that read it.
- **Does not own:** documents, editions and their stored texts ([Document Collections](../../platform/document-collections/REQUIREMENTS.md)); who may read or change, which edition a reader or a tool is at, what a proposal is and the words about it, the documents at hand and the record of a tool call ([Story Play](../story-play/REQUIREMENTS.md)); how a tool is composed into an agent's turn ([Agents](../../ai/agents/REQUIREMENTS.md)); HTTP ([API](../../../apps/api/REQUIREMENTS.md)); screens ([Library Web](../../web/library/REQUIREMENTS.md)).

## Purpose

Library reads the documents of one edition of a [Library](../../../docs/product/storyteller/library-and-workbench.md), so that everyone who reads it gets the same answer, the Storyteller through its tools included, and checks and saves what is to change in it.
Consumers: `@offscreen/story-play` (participants' reads, the check and publication of a proposal, development inspection, and the Storyteller's tools of `./agent-tools`).

## Promises

- **LIB-P1** **A Library is read as it stood.** A read of an edition gives what the Library held then, however it has changed since.
  For: [history is immutable](../../../docs/product/story/continuity-and-history.md#invariants), [what participants see](../../../docs/product/storyteller/library-and-workbench.md#what-participants-see), [Story Play](../story-play/REQUIREMENTS.md) (SP-55, SP-96).
- **LIB-P2** **A read tells nothing about what the edition did not hold.** Somebody who names a document that was not there learns nothing about it.
  For: [who sees a story](../../../docs/product/policies/privacy-and-data.md#who-sees-a-story), [Story Play](../story-play/REQUIREMENTS.md) (SP-99, SP-306).
- **LIB-P3** **What is held never passes for absent.** A caller gets everything an edition holds, or is told that it could not be read.
  For: [publication](../../../docs/product/storyteller/library-and-workbench.md#publication), [Story Play](../story-play/REQUIREMENTS.md) (SP-62, SP-278).
- **LIB-P4** **The Storyteller can look things up, and only look up.** It can find and read what the Libraries of its step hold, earlier versions included, and can change nothing in them.
  For: [working from the story's sources](../../../docs/product/storyteller/memory-and-research.md#working-from-the-storys-sources), [what the Storyteller never decides](../../../docs/product/storyteller/role-and-authority.md#what-the-storyteller-never-decides), [Story Play](../story-play/REQUIREMENTS.md) (SP-54).
- **LIB-P5** **What would keep a change out is told before it is saved.** A caller learns what is wrong with proposed changes, all at once, and saving them gives one edition of the Library or nothing.
  For: [publication](../../../docs/product/storyteller/library-and-workbench.md#publication), [Story Play](../story-play/REQUIREMENTS.md) (SP-62, SP-81).

## Interface

### Offers

| Name                                                                                    | Kind     | Statements                                       |
| --------------------------------------------------------------------------------------- | -------- | ------------------------------------------------ |
| `.`: `createLibraryServices`                                                            | function | LIB-14                                           |
| `reading.listPage`, `reading.listLive`                                                  | methods  | LIB-4 to LIB-8                                   |
| `reading.readVersion`, `listVersions`, `findEditionVersions`                            | methods  | LIB-9, LIB-10, LIB-22                            |
| `reading.findDocument`, `reading.readText`                                              | methods  | LIB-11, LIB-12                                   |
| `reading.readChanges`                                                                   | method   | LIB-13                                           |
| `changes.check`, `changes.commit`                                                       | methods  | LIB-30 to LIB-41, LIB-52, LIB-53, LIB-56, LIB-57 |
| `ManagedLibrary`, `LibraryChanges`, `LibraryCheck`: what a change is given and answered | types    | LIB-30, LIB-32                                   |
| `ChangeProblem`, `EditionProblem`: a problem as a code                                  | types    | LIB-32 to LIB-36, LIB-49                         |
| `LiveDocument`, `PublishedChanges`: what the reads answer                               | types    | LIB-7, LIB-13                                    |
| `./agent-tools`: `createLibraryTools`, the four tools                                   | function | LIB-17, LIB-29                                   |
| `./testing`: `MemoryLibraryReading`, the reads in memory, for tests                     | class    | LIB-42 to LIB-44                                 |

### Errors

| Error                                                      | Means                                                                   | What changed    | Statements    |
| ---------------------------------------------------------- | ----------------------------------------------------------------------- | --------------- | ------------- |
| `invalid_cursor`                                           | The cursor names no document the list shows                             | Nothing: a read | LIB-6         |
| `not_available`, or no answer                              | The edition or the document is not there                                | Nothing: a read | LIB-8, LIB-10 |
| `the story Library edition is missing`                     | All live documents, a check or a commit were asked of a missing edition | Nothing         | LIB-8, LIB-31 |
| `Library edition refused`, `Library edition not committed` | Document Collections refused a commit                                   | Nothing         | LIB-40        |
| A tool refusal, `unknown-library`                          | The call names no Library of its scope                                  | Nothing: a read | LIB-18        |
| A tool refusal, `not-found`                                | No path, version or edition of that name is there                       | Nothing: a read | LIB-23        |
| A tool refusal, `invalid_cursor`                           | The cursor of a history is not one that a history gave                  | Nothing: a read | LIB-22        |
| A tool refusal of a search                                 | The search refused the query                                            | Nothing: a read | LIB-24        |

### Configuration

None: the package reads no setting; what it reads arrives with each call.

## Required behavior

### Reading an edition

- **LIB-1** A read answers for the edition the caller names: nothing saved later, and nothing removed by then, is part of it. (for LIB-P1)
- **LIB-2** Every read, check and commit runs in the transaction its caller gives it, and the package opens none. (inspection)
  Without it, the reads of one operation could see two states. (for LIB-P1)
- **LIB-3** The package checks no right: it tells Document Collections that a read is authorized, and hands it the manager a change is made as, because its caller has decided who may read and change.
  Without it, a right would be decided in two places, which could disagree. (for LIB-P2)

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
- **LIB-46** **Limit:** a read of a document's newest version takes the same number of queries however many versions it has.
  Without it, each read of a document that is revised often would cost as much as its whole history. (for LIB-P3)
- **LIB-11** The document at an exact path as of the edition is found, or none where no document is there. (for LIB-P1)
- **LIB-12** The text at an exact path as of the edition is given; no document there and a text that cannot be read are answered apart. (for LIB-P3)

### Reading changes

- **LIB-13** The documents one edition changed are read in pages: for each its id, whether it was added, removed or replaced, and its path before and after, never its text; an edition that is not there has none. (for LIB-P1)

### Checking and saving changes

**Changes** are documents to publish, each by path and text, and paths to remove. An entry may also name the path its document had before them, and then needs no text. Their caller names the Library by its id and by the manager they are made as; a check is also given the paths the caller expects the Library to hold afterwards.

- **LIB-30** A check and a commit start from the Library's current edition and the documents live in it, read as the manager the caller names. (for LIB-P5)
- **LIB-31** If that manager has no current edition of the Library, a check and a commit fail, and nothing is saved.
  Without it, a missing Library would pass for an empty one. (for LIB-P3, LIB-P5)
- **LIB-32** A check writes nothing, and answers that edition, its documents and every problem it found, each as a code with the facts a sentence about it needs, never a sentence. (for LIB-P5)
- **LIB-33** A check names, by list and place, a path published twice or removed twice, one both removed and published without an earlier path, a removal where no document is, and an expected path that would hold none. (for LIB-P5)
- **LIB-49** A check names each move from a path without a document, of a document that another entry moves or the changes remove, and onto a document that they neither move nor remove. (for LIB-P5)
- **LIB-34** A check names each path that [DC-17 or DC-86](../../platform/document-collections/REQUIREMENTS.md#documents-and-their-paths) refuses and, when every path is sound, one that would be both a document and the folder of another (DC-18). (for LIB-P5)
- **LIB-35** A check names an entry whose text is that of another document that the Library holds, with that document, unless the changes remove it or give it another text: a move, a rollover or a swap.
  Without it, the Library fills with copies that later disagree. (for LIB-P5)
- **LIB-36** Where a check finds no such problem and every entry has its text or an earlier path, it also names what Document Collections refuses in the edition a commit would make, a title or a limit of a batch among them (DC-85, DC-86), with its reason as data (DC-171). (for LIB-P5)
- **LIB-37** A commit saves the changes as one edition of the Library, and answers its number. (for LIB-P5)
- **LIB-38** In that edition an entry without an earlier path revises the document that stays at its path, or else creates a plain text document titled by the last part of the path, and a removed document is gone. (for LIB-P5)
- **LIB-47** An entry with an earlier path keeps the document that was there: it is at the entry's path, with the entry's text, or its own where the entry has none, and titled by its last part when the path is another one.
  Without it, a rename would lose the document's history. (for LIB-P5)
- **LIB-48** Earlier and removed paths name documents as they were before the changes, so one commit may swap paths, move along a chain, and move onto a path that a removal or another move frees. (for LIB-P5)
- **LIB-51** If a commit is given a move from a path where no document is, it fails, and nothing is saved.
  Without it, a new empty document would take the place of the one to move. (for LIB-P5)
- **LIB-39** A commit that publishes only documents with the text they have at their paths, and moves none to another path and removes none, makes no edition and answers the current one. (for LIB-P5)
- **LIB-41** A commit with nothing to publish or remove makes an edition that holds what the current one holds ([DC-34](../../platform/document-collections/REQUIREMENTS.md#managed-collections)). (for LIB-P5)
- **LIB-40** If Document Collections refuses the edition or does not commit it, the commit fails, and nothing is saved. (for LIB-P5)

### Replacing all documents

- **LIB-52** A check and a commit can be asked to replace all documents: those that the changes publish are then all that the Library holds afterwards, and every other one is removed, in the same edition.
  Without it, a [setup](../../../docs/product/story/configuration.md#setup-and-first-passage) that takes the place of another would leave some of its documents behind. (for LIB-P5)
- **LIB-55** A replacement is given by path and text alone, and takes neither an earlier path nor a path to remove. (inspection)
  Without it, it could rest on a document that its writer was not shown. (for LIB-P5)
- **LIB-53** A replacement is checked and saved by the same rules as other changes.
  Without it, a check could accept what the commit then refuses. (for LIB-P5)
- **LIB-57** Every document of a replacement is a new one, also at the path and with the text of one that it replaces.
  Without it, the history of a document would show a text of a setup that its story no longer has. (for LIB-P2, LIB-P5)
- **LIB-56** LIB-35 names no copy in a replacement, which gives every text itself.
  Without it, a text could be refused because of a document that its writer was not shown. (for LIB-P5)

### What the package gives out

- **LIB-14** `@offscreen/library` exports at runtime exactly `createLibraryServices`, which gives the services `reading` and `changes` over the Document Collections operations it is given. (for LIB-P1, LIB-P5)
- **LIB-29** `@offscreen/library/agent-tools` exports at runtime exactly `createLibraryTools`, and loading `@offscreen/library` loads nothing of Agents.
  Without it, the API, which runs no agent, would load what runs an agent. (for LIB-P4)

### The reads in memory

- **LIB-42** `@offscreen/library/testing` exports at runtime exactly `MemoryLibraryReading`, and neither `@offscreen/library` nor `./agent-tools` loads it.
  Without it, each package that tests over a Library would write its own reads, and they would drift apart. (for LIB-P1)
- **LIB-43** `MemoryLibraryReading` answers the reads of an edition over the documents a test names, as Document Collections would: an edition holds what was saved by it, nothing removed by then, and what is not there or has no readable text is `not_available`.
  Without it, a test could pass over reads that the real ones would not give. (for LIB-P1, LIB-P3)
- **LIB-44** `MemoryLibraryReading` pages a list by path and a history newest first, at most what the caller asks and the test allows; asked no number, two documents or one version.
  Without it, a read of all could pass without ever following a page. (for LIB-P3)

### The Storyteller's tools

The **scope** of a tool is the Libraries it is bound to: one of its own, and references, each with an alias. Each is named at one edition.

- **LIB-17** `createLibraryTools` gives the tools `library_list`, `library_search`, `library_read` and `library_history`, in this order, each a read.
  The order is what a model is told of them. (for LIB-P4)
- **LIB-18** A call reads the own Library of its scope, unless it names a reference by collection id or alias; any other name is refused `unknown-library` before anything is read. (for LIB-P2, LIB-P4)
- **LIB-19** Each call answers of the edition its scope names for that Library, in one snapshot that the caller gives it: nothing published later, and nothing of a Library outside the scope. (for LIB-P1, LIB-P2)
- **LIB-20** `library_list` lists the documents by path, at most 50 a page, each with its path and version; a prefix narrows the listing, and while more remain the answer names the last path, which the next call gives as its cursor.
  That list is not the one of LIB-4: the model reads paths anyway. (for LIB-P3, LIB-P4)
- **LIB-21** `library_read` gives the document at an exact path, its text and version; a version from its history reads that earlier one. (for LIB-P4)
- **LIB-22** `library_history` gives the versions of the document at an exact path, newest first, at most 50 a page, each with its first edition, path and title.
  While more remain, `next` is the last shown edition, the cursor of the next call; what is no edition number is refused `invalid_cursor`. (for LIB-P3, LIB-P4)
- **LIB-23** A path, a version or an edition that is not there is refused `not-found`, never answered as empty. (for LIB-P2, LIB-P3)
- **LIB-24** `library_search` compares words; each result names the document, its version, the place and an excerpt, at most 20 in all.
  Finding nothing is told as finding nothing, never as proof that something is not so, and a search that stopped early says that it is incomplete. (for LIB-P3, LIB-P4)
- **LIB-25** The definitions of the four tools are enough to use them: every field of every tool is described. (for LIB-P4)
- **LIB-26** Each refusal of a Library tool says in words what to do, beside its code.
  Without it, the Storyteller spends paid calls on guessing. (for LIB-P4)

## Services

Library is three services ([what this section is](../../../.agents/rules/service-structure.md#the-service-list)). One serves every reader inside the caller's transaction, one a model, in words and in a snapshot of its own, and one whoever changes a Library.

| Service                 | Responsible for                                       | Statements                                                             | May call         | Not its job                                                             |
| ----------------------- | ----------------------------------------------------- | ---------------------------------------------------------------------- | ---------------- | ----------------------------------------------------------------------- |
| `LibraryReadingService` | Reads a Library as it stood at an edition             | LIB-1, LIB-4 to LIB-13, LIB-15, LIB-46                                 | none             | Who may read, and which edition a reader is at                          |
| `LibraryToolsService`   | Answers the Storyteller's four tools over a scope     | LIB-18 to LIB-24, LIB-26, LIB-45                                       | `LibraryReading` | Which editions are in the scope                                         |
| `LibraryChangeService`  | Checks proposed changes and saves them as one edition | LIB-30 to LIB-41, LIB-47 to LIB-49, LIB-51 to LIB-53, LIB-55 to LIB-57 | `LibraryReading` | What a proposal is, words about a problem, and a transaction of its own |

`LibraryToolsService` has four constructor dependencies: `documents` lists for a model, `search` compares words, `reading` finds a document, reads a version of it and pages its history, and `snapshot` gives each call one state.

These statements hold for the package as a whole: LIB-2 (the transaction of every call), LIB-16 (what every read does), LIB-3 (who decides a right), LIB-14, LIB-29 and LIB-42 (the public surfaces), LIB-43 and LIB-44 (the reads in memory), and LIB-17, LIB-25, LIB-27 and LIB-28 (what the tools are, which `agent-tools/` declares).

## Files

Library is exactly these files ([what this section is](../../../.agents/rules/service-structure.md#the-file-list)).

| Folder         | Holds                                       | May import from        |
| -------------- | ------------------------------------------- | ---------------------- |
| `reading/`     | The reads of one edition                    | none                   |
| `changes/`     | Checking and saving changes                 | `reading/`             |
| `agent-tools/` | The Storyteller's tools and its entry       | `reading/`             |
| `testing/`     | The reads in memory, the `./testing` export | `reading/`             |
| `./`           | The main entry and wiring                   | `reading/`, `changes/` |

| File                                       | Its job                                                                                                                                                | Must not hold                                                     |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| `index.ts`                                 | The public surface of `.` (LIB-14).                                                                                                                    | Any logic, and anything of `agent-tools/`                         |
| `library.module.ts`                        | Creates the reading and change services over the Document Collections operations it is given.                                                          | The tools (`agent-tools/library-tools.module.ts`)                 |
| `reading/library-reading.service.ts`       | `LibraryReadingService`: the pages, documents, versions and their history, texts and changes of an edition.                                            | Which edition a reader is at (Story Play)                         |
| `reading/library-reading.rules.ts`         | The version a read asks for, whether a version is live at an edition, a page of changes, the pass of a read and the error of a missing edition.        | Reading anything (`reading/library-reading.service.ts`)           |
| `reading/library-reading.types.ts`         | Declares what is read of Document Collections and what the reads answer.                                                                               | Shapes a browser parses (Story Play's `schemas/reads.schema.ts`)  |
| `changes/library-change.service.ts`        | `LibraryChangeService`: the current edition of a Library, the check of changes against it and their commit.                                            | Words about a proposal (Story Play)                               |
| `changes/library-change.rules.ts`          | What a check finds wrong, as codes, and the prepared edition a check judges and a commit saves.                                                        | Reading or writing anything (`changes/library-change.service.ts`) |
| `changes/library-change.mapper.ts`         | Changes as the edition changes of Document Collections, against the live documents.                                                                    | Committing them (`changes/library-change.service.ts`)             |
| `changes/library-change.types.ts`          | Declares a managed Library, its changes, a check and the problems of one, and what is asked of Document Collections to save.                           | What the reads answer (`reading/library-reading.types.ts`)        |
| `agent-tools/index.ts`                     | The public surface of `./agent-tools` (LIB-29).                                                                                                        | Any logic                                                         |
| `agent-tools/library-tools.module.ts`      | Creates the tools service and the four tools over it, in their order (LIB-17).                                                                         | What a tool says (the `*.tool.ts` files)                          |
| `agent-tools/library-tools.service.ts`     | `LibraryToolsService`: the list, read, history and search the tools ask for, refused in words the model can act on.                                    | A second walk of a history (`reading/library-reading.service.ts`) |
| `agent-tools/library-tools.rules.ts`       | The Library a call names, what each refusal tells the model to do, the cursor of a history and what one answer holds (LIB-18, LIB-22, LIB-26, LIB-45). | Reading anything (`agent-tools/library-tools.service.ts`)         |
| `agent-tools/library-tools.types.ts`       | Declares a tool, its scope, the snapshot it is given, what it reads of Document Collections and the bounds of a call.                                  | Argument and result shapes of one tool (that `*.tool.ts`)         |
| `agent-tools/library-list.tool.ts`         | The `library_list` tool: its description, input and output, and the call of `LibraryToolsService`; the `library` argument of all.                      | The read itself (`agent-tools/library-tools.service.ts`)          |
| `agent-tools/library-search.tool.ts`       | The `library_search` tool: its description, input and output, and the call of `LibraryToolsService`.                                                   | The read itself (`agent-tools/library-tools.service.ts`)          |
| `agent-tools/library-read.tool.ts`         | The `library_read` tool: its description, input, output and pages, and the call of `LibraryToolsService`; the `path` argument.                         | The read itself (`agent-tools/library-tools.service.ts`)          |
| `agent-tools/library-history.tool.ts`      | The `library_history` tool: its description, input and output, and the call of `LibraryToolsService`.                                                  | The read itself (`agent-tools/library-tools.service.ts`)          |
| `testing/index.ts`                         | The `./testing` export (LIB-42).                                                                                                                       | Behavior: the file beside it                                      |
| `testing/memory-library-reading.client.ts` | `MemoryLibraryReading`: the reads Library asks of Document Collections, over documents a test names (LIB-43, LIB-44).                                  | Documents of any test, and anything a host that runs needs        |

## Owned data

None: the package has no table; the documents belong to Document Collections.

## Invariants

- **LIB-16** No read writes or removes anything. (inspection) (for LIB-P1)

## Bounds

- **LIB-15** **Limit:** a page of the document list and a page of changes each hold at most 50 documents. (for LIB-P3)
- **LIB-27** `library_read` gives at most 10,000 UTF-16 units of a text in one call, never half a character, and says where the rest begins, which a further call can ask for.
  Without it, a long document could not be read to its end. (for LIB-P3)
- **LIB-45** **Limit:** a `library_list`, `library_search` or `library_history` answer has at most 32 KiB of JSON.
  A page holds fewer entries and `next` goes on; a search gives the first matches that fit, as incomplete.
  Without it, the Storyteller would get a note instead and reach no entry. (for LIB-P3)
- **LIB-28** **Limit:** a call of a Library tool takes at most 16 KiB, which holds each of its arguments at its own limit.
  Without it, a document could be named that no call could read. (for LIB-P3)

## Best effort

None: every call gives its whole answer or says that it cannot.

## Concerns

| Concern                   | Answer                                                                                                              |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Authorization             | LIB-3, LIB-18                                                                                                       |
| Untrusted input           | LIB-6, LIB-9, LIB-18, LIB-22, LIB-28, LIB-34, LIB-36                                                                |
| Secrets and personal data | LIB-5, LIB-13                                                                                                       |
| Concurrent calls          | LIB-2, LIB-19, LIB-40                                                                                               |
| Repetition and retry      | LIB-37, LIB-39: a read repeated at the same edition answers the same; a commit belongs to its caller's transaction. |
| A dependency fails        | LIB-8, LIB-12, LIB-23, LIB-31, LIB-40                                                                               |
| Atomicity                 | LIB-37, LIB-40                                                                                                      |
| Retention and erasure     | None: the package has no table.                                                                                     |
| Telemetry                 | None: the package records nothing.                                                                                  |
| Paid or external calls    | None: it calls only Document Collections, in the database.                                                          |

## Not required

- Deciding who may read or change, and at which edition a reader is: [Story Play](../story-play/REQUIREMENTS.md).
- The words about a proposal, and what only a proposal can get wrong: [Story Play](../story-play/REQUIREMENTS.md).
- Storing documents, editions and texts: [Document Collections](../../platform/document-collections/REQUIREMENTS.md).
- Searching documents: [Document Collections](../../platform/document-collections/REQUIREMENTS.md), which `library_search` asks.
- Recording, repeating and announcing a tool call: [Story Play](../story-play/REQUIREMENTS.md).

## Open questions

- Two new documents of one submission that have the same text are accepted, since LIB-35 compares only with documents the Library holds. Is that wanted? Decides: the owner. Waits: LIB-35.
