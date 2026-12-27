# packages/domain/library requirements

- **ID prefix:** `LIB`
- **Kind:** server package
- **Owns:** reading a Library, a story's or a referenced collection of notes, as it stood at an edition, and the Storyteller's tools that read it.
- **Does not own:** documents, editions and their stored texts ([Document Collections](../../platform/document-collections/REQUIREMENTS.md)); who may read, which edition a reader or a tool is at, the documents at hand and the record of a tool call ([Story Play](../story-play/REQUIREMENTS.md)); how a tool is composed into an agent's turn ([Agents](../../ai/agents/REQUIREMENTS.md)); HTTP ([API](../../../apps/api/REQUIREMENTS.md)); screens ([Library Web](../../web/library/REQUIREMENTS.md)).

## Purpose

Library reads the documents of one edition of a [Library](../../../docs/product/storyteller/library-and-workbench.md), so that everyone who reads it gets the same answer, the Storyteller through its tools included.
Consumers: `@offscreen/story-play` (participants' reads, the check of a proposal, development inspection, and the Storyteller's tools of `./agent-tools`).

## Promises

- **LIB-P1** **A Library is read as it stood.** A read of an edition gives what the Library held then, however it has changed since.
  For: [history is immutable](../../../docs/product/story/continuity-and-history.md#invariants), [what participants see](../../../docs/product/storyteller/library-and-workbench.md#what-participants-see), [Story Play](../story-play/REQUIREMENTS.md) (SP-55, SP-96).
- **LIB-P2** **A read tells nothing about what the edition did not hold.** Somebody who names a document that was not there learns nothing about it.
  For: [who sees a story](../../../docs/product/policies/privacy-and-data.md#who-sees-a-story), [Story Play](../story-play/REQUIREMENTS.md) (SP-99, SP-306).
- **LIB-P3** **What is held never passes for absent.** A caller gets everything an edition holds, or is told that it could not be read.
  For: [publication](../../../docs/product/storyteller/library-and-workbench.md#publication), [Story Play](../story-play/REQUIREMENTS.md) (SP-62, SP-278).
- **LIB-P4** **The Storyteller can look things up, and only look up.** It can find and read what the Libraries of its step hold, earlier versions included, and can change nothing in them.
  For: [working from the story's sources](../../../docs/product/storyteller/memory-and-research.md#working-from-the-storys-sources), [what the Storyteller never decides](../../../docs/product/storyteller/role-and-authority.md#what-the-storyteller-never-decides), [Story Play](../story-play/REQUIREMENTS.md) (SP-54).

## Interface

### Offers

| Name                                                      | Kind     | Statements     |
| --------------------------------------------------------- | -------- | -------------- |
| `.`: `createLibraryServices`                              | function | LIB-14         |
| `reading.listPage`, `reading.listLive`                    | methods  | LIB-4 to LIB-8 |
| `reading.readVersion`, `findEditionVersions`              | methods  | LIB-9, LIB-10  |
| `reading.findDocument`, `reading.readText`                | methods  | LIB-11, LIB-12 |
| `reading.readChanges`                                     | method   | LIB-13         |
| `LibraryReading`: what is read of an edition              | type     | LIB-14         |
| `LiveDocument`, `PublishedChanges`: what the reads answer | types    | LIB-7, LIB-13  |
| `./agent-tools`: `createLibraryTools`, the four tools     | function | LIB-17, LIB-29 |
| `LibraryTool`, `LibraryToolScope`, `LibrarySnapshot`      | types    | LIB-18, LIB-19 |

### Errors

| Error                                  | Means                                              | What changed    | Statements    |
| -------------------------------------- | -------------------------------------------------- | --------------- | ------------- |
| `invalid_cursor`                       | The cursor names no document the list shows        | Nothing: a read | LIB-6         |
| `not_available`, or no answer          | The edition or the document is not there           | Nothing: a read | LIB-8, LIB-10 |
| `the story Library edition is missing` | All live documents were asked of a missing edition | Nothing: a read | LIB-8         |
| A tool refusal, `unknown-library`      | The call names no Library of its scope             | Nothing: a read | LIB-18        |
| A tool refusal, `not-found`            | No path, version or edition of that name is there  | Nothing: a read | LIB-23        |
| A tool refusal of a search             | The search refused the query                       | Nothing: a read | LIB-24        |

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

- **LIB-14** `@offscreen/library` exports at runtime exactly `createLibraryServices`, which gives the service `reading` over the Document Collections reads it is given. (for LIB-P1)
- **LIB-29** `@offscreen/library/agent-tools` exports at runtime exactly `createLibraryTools`, and loading `@offscreen/library` loads nothing of Agents.
  Without it, the API, which only reads, would load the libraries that run an agent. (for LIB-P4)

### The Storyteller's tools

The **scope** of a tool is the Libraries it is bound to: one of its own, and references, each with an alias. Each is named at one edition.

- **LIB-17** `createLibraryTools` gives the tools `library_list`, `library_search`, `library_read` and `library_history`, in this order, each a read.
  The order is what a model is told of them. (for LIB-P4)
- **LIB-18** A call reads the own Library of its scope, unless it names a reference by collection id or alias; any other name is refused `unknown-library` before anything is read. (for LIB-P2, LIB-P4)
- **LIB-19** Each call answers of the edition its scope names for that Library, in one snapshot that the caller's `LibrarySnapshot` gives it: nothing published later, and nothing of a Library outside the scope. (for LIB-P1, LIB-P2)
- **LIB-20** `library_list` lists the documents by path, at most 50 a page, each with its path and version; a prefix narrows the listing, and while more remain the answer names the last path, which the next call gives as its cursor.
  That list is not the one of LIB-4: the model reads paths anyway. (for LIB-P3, LIB-P4)
- **LIB-21** `library_read` gives the document at an exact path, its text and version; a version from its history reads that earlier one. (for LIB-P4)
- **LIB-22** `library_history` gives the versions of the document at an exact path, oldest first, each with the edition it began at, its path and title. (for LIB-P4)
- **LIB-23** A path, a version or an edition that is not there is refused `not-found`, never answered as empty. (for LIB-P2, LIB-P3)
- **LIB-24** `library_search` compares words; each result names the document, its version, the place and an excerpt, at most 20 in all.
  Finding nothing is told as finding nothing, never as proof that something is not so, and a search that stopped early says that it is incomplete. (for LIB-P3, LIB-P4)
- **LIB-25** The definitions of the four tools are enough to use them: every field of every tool is described. (for LIB-P4)
- **LIB-26** Each refusal of a Library tool says in words what to do, beside its code.
  Without it, the Storyteller spends paid calls on guessing. (for LIB-P4)

## Services

Library is two services ([what this section is](../../../.agents/rules/service-structure.md#the-service-list)). They differ in consumer: one serves every reader inside the caller's transaction, the other a model, in words and in a snapshot of its own.

| Service                 | Responsible for                                   | Statements                     | May call         | Not its job                                    |
| ----------------------- | ------------------------------------------------- | ------------------------------ | ---------------- | ---------------------------------------------- |
| `LibraryReadingService` | Reads a Library as it stood at an edition         | LIB-1, LIB-4 to LIB-13, LIB-15 | none             | Who may read, and which edition a reader is at |
| `LibraryToolsService`   | Answers the Storyteller's four tools over a scope | LIB-18 to LIB-24, LIB-26       | `LibraryReading` | Which editions are in the scope                |

`LibraryToolsService` has four constructor dependencies: `documents` lists and reads for a model, `search` compares words, `reading` finds a document and its history, and `snapshot` gives each call one state.

These statements hold for the package as a whole: LIB-2 and LIB-16 (what every read does), LIB-3 (the pass of every read), LIB-14 and LIB-29 (the public surface), and LIB-17, LIB-25, LIB-27 and LIB-28 (what the tools are, which `agent-tools/` declares).

## Files

Library is exactly these files ([what this section is](../../../.agents/rules/service-structure.md#the-file-list)).

| Folder         | Holds                                 | May import from |
| -------------- | ------------------------------------- | --------------- |
| `reading/`     | The reads of one edition              | none            |
| `agent-tools/` | The Storyteller's tools and its entry | `reading/`      |
| `./`           | The main entry and wiring             | `reading/`      |

| File                                   | Its job                                                                                                                           | Must not hold                                                     |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `index.ts`                             | The public surface of `.` (LIB-14).                                                                                               | Any logic, and anything of `agent-tools/`                         |
| `library.module.ts`                    | Creates the reading service over the Document Collections reads it is given.                                                      | The tools (`agent-tools/library-tools.module.ts`)                 |
| `reading/library-reading.service.ts`   | `LibraryReadingService`: the pages, documents, versions, texts and changes of an edition.                                         | Which edition a reader is at (Story Play)                         |
| `reading/library-reading.rules.ts`     | The version a read asks for, whether a version is live at an edition, a page of changes and the pass of a read.                   | Reading anything (`reading/library-reading.service.ts`)           |
| `reading/library-reading.types.ts`     | Declares what is read of Document Collections and what the reads answer.                                                          | Shapes a browser parses (Story Play's `schemas/reads.schema.ts`)  |
| `agent-tools/index.ts`                 | The public surface of `./agent-tools` (LIB-29).                                                                                   | Any logic                                                         |
| `agent-tools/library-tools.module.ts`  | Creates the tools service and the four tools over it, in their order (LIB-17).                                                    | What a tool says (the `*.tool.ts` files)                          |
| `agent-tools/library-tools.service.ts` | `LibraryToolsService`: the list, read, history and search the tools ask for, refused in words the model can act on.               | A second walk of a history (`reading/library-reading.service.ts`) |
| `agent-tools/library-tools.rules.ts`   | The Library a call names, and what each refusal tells the model to do (LIB-18, LIB-26).                                           | Reading anything (`agent-tools/library-tools.service.ts`)         |
| `agent-tools/library-tools.types.ts`   | Declares a tool, its scope, the snapshot it is given, what it reads of Document Collections and the bounds of a call.             | Argument and result shapes of one tool (that `*.tool.ts`)         |
| `agent-tools/library-list.tool.ts`     | The `library_list` tool: its description, input and output, and the call of `LibraryToolsService`; the `library` argument of all. | The read itself (`agent-tools/library-tools.service.ts`)          |
| `agent-tools/library-search.tool.ts`   | The `library_search` tool: its description, input and output, and the call of `LibraryToolsService`.                              | The read itself (`agent-tools/library-tools.service.ts`)          |
| `agent-tools/library-read.tool.ts`     | The `library_read` tool: its description, input, output and pages, and the call of `LibraryToolsService`; the `path` argument.    | The read itself (`agent-tools/library-tools.service.ts`)          |
| `agent-tools/library-history.tool.ts`  | The `library_history` tool: its description, input and output, and the call of `LibraryToolsService`.                             | The read itself (`agent-tools/library-tools.service.ts`)          |

## Owned data

None: the package has no table; the documents belong to Document Collections.

## Invariants

- **LIB-16** No read writes or removes anything. (inspection) (for LIB-P1)

## Bounds

- **LIB-15** **Limit:** a page of the document list and a page of changes each hold at most 50 documents. (for LIB-P3)
- **LIB-27** `library_read` gives at most 10,000 UTF-16 units of a text in one call, never half a character, and says where the rest begins, which a further call can ask for.
  Without it, a long document could not be read to its end. (for LIB-P3)
- **LIB-28** **Limit:** a call of a Library tool takes at most 16 KiB, which holds each of its arguments at its own limit.
  Without it, a document could be named that no call could read. (for LIB-P3)

## Best effort

None: every read gives its whole answer or says that it cannot.

## Concerns

| Concern                   | Answer                                                      |
| ------------------------- | ----------------------------------------------------------- |
| Authorization             | LIB-3, LIB-18                                               |
| Untrusted input           | LIB-6, LIB-9, LIB-18, LIB-28                                |
| Secrets and personal data | LIB-5, LIB-13                                               |
| Concurrent calls          | LIB-2, LIB-19                                               |
| Repetition and retry      | None: a read repeated at the same edition answers the same. |
| A dependency fails        | LIB-8, LIB-12, LIB-23                                       |
| Atomicity                 | None: nothing is written.                                   |
| Retention and erasure     | None: the package stores nothing.                           |
| Telemetry                 | None: the package records nothing.                          |
| Paid or external calls    | None: it calls only Document Collections, in the database.  |

## Not required

- Deciding who may read, and at which edition: [Story Play](../story-play/REQUIREMENTS.md).
- Storing documents, editions and texts: [Document Collections](../../platform/document-collections/REQUIREMENTS.md).
- Searching documents: [Document Collections](../../platform/document-collections/REQUIREMENTS.md), which `library_search` asks.
- Recording, repeating and announcing a tool call: [Story Play](../story-play/REQUIREMENTS.md).

## Open questions

None: no statement waits for a decision.
