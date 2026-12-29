# packages/web/library requirements

- **ID prefix:** `LW`
- **Kind:** web package
- **Owns:** the story archive screen: browsing a story's committed Library documents as of one passage, a document's version history, and what the screen shows while it reads, fails or is refused.
- **Does not own:** which documents a reader may see and their classification ([Story Play](../../domain/story-play/REQUIREMENTS.md)), keeping them ([Document Collections](../../platform/document-collections/REQUIREMENTS.md)), rendering a document's text ([document-viewer](../document-viewer/REQUIREMENTS.md)), the session fence and the retry of a read ([authn-web](../authn/REQUIREMENTS.md)), the transport ([web-http](../http/REQUIREMENTS.md)).

## Purpose

The archive lets a participant explore the supporting documents of their story, and how they changed, as they were at any passage ([what participants see](../../../docs/product/storyteller/library-and-workbench.md#what-participants-see)).
Consumers: `@offscreen/web` (the archive page of a story).

## Promises

- **LW-P1** **The Library as it then was.** At every passage of their story, the reader finds the documents that the story had then, in the folders the Storyteller put them in, also what was changed or removed later, and the earlier versions of each. What is shown belongs to the passage and the document that the reader chose.
  For: [what participants see](../../../docs/product/storyteller/library-and-workbench.md#what-participants-see), [the Storyteller decides how to organize them](../../../docs/product/storyteller/library-and-workbench.md#the-library), [a past passage is shown with what was true then](../../../docs/product/story/continuity-and-history.md#invariants).
- **LW-P2** **Nothing private is shown.** The archive shows no draft and nothing else from the Storyteller's private work.
  For: [what participants see](../../../docs/product/storyteller/library-and-workbench.md#what-participants-see), [the workspace is never the story](../../../docs/product/storyteller/library-and-workbench.md#invariants).
- **LW-P3** **A place in the archive is found again.** A reload, the Back button and a kept address lead to the same passage, document and version, and the story itself is one step away.
  For: [getting around](../../../docs/product/experience/getting-around.md#purpose), [signing in leads back to the page that was asked for](../../../apps/web/REQUIREMENTS.md) (WEB-57).
- **LW-P4** **The reader knows what they are looking at.** Still loading, failed, empty, erased and not available are told apart. A part that fails leaves the others usable, and can be tried again where that can help.
  For: [states of the story context](../../../docs/product/experience/story-context.md#states), [waiting is never a blank screen](../../../docs/product/policies/responsiveness.md#required-behavior), [Document Collections](../../platform/document-collections/REQUIREMENTS.md) (DC-P1).
- **LW-P5** **Looking changes nothing.** Reading the archive never continues the story, writes anything or spends anything.
  For: [revisiting changes nothing](../../../docs/product/story/continuity-and-history.md#invariants), [looking is not steering](../../../docs/product/experience/story-context.md#invariants).
- **LW-P6** **Only for the account that opened it.** Once the browser learns that the session has changed, nothing of the archive stays on the screen, and none of it is ever written to the browser's storage.
  For: [who sees a story](../../../docs/product/policies/privacy-and-data.md#who-sees-a-story), [authentication](../../../docs/system/identity-and-access.md#authentication).
- **LW-P7** **Everyone can use it.** The archive works by keyboard, with a screen reader and in a narrow window, and shows names in any script correctly.
  For: [accessibility](../../../docs/product/policies/accessibility.md#required-behavior).
- **LW-P8** **The page arrives filled.** Whoever opens the archive gets a page that already holds what the server could read. The page around it adds no archive logic of its own.
  For: [Web](../../../apps/web/REQUIREMENTS.md) (WEB-1), [waiting is never a blank screen](../../../docs/product/policies/responsiveness.md#required-behavior).

## Interface

The package exports TypeScript source through its export map; consumers import only these entries.

### Offers

| Name                                                                                                  | Kind     | Statements          |
| ----------------------------------------------------------------------------------------------------- | -------- | ------------------- |
| `ArchiveScreen`                                                                                       | screen   | LW-1 to LW-9, LW-21 |
| `./server`: `loadArchive`, the first view for the page, or the address of the latest passage to go to | function | LW-2, LW-10, LW-21  |

### Errors

None: the screen shows every failure itself, and `loadArchive` leaves a failed read to the browser (LW-10).

### Configuration

None: the package reads no setting; the API's address arrives with the call of `loadArchive`.

## Required behavior

### What the archive shows

- **LW-1** The archive shows a story's committed documents as of one passage, as the API returns them ([SP-96](../../domain/story-play/REQUIREMENTS.md)) and under the folders of their paths, and never a draft or anything from the Storyteller's workspace. (for LW-P1, LW-P2)
- **LW-26** A document that the Storyteller has at hand at the passage is marked "(at hand)" in the list. (no reason found)
- **LW-3** The reader can choose any passage of the story, the latest one in one step, and sees the documents as they were then, including documents deleted since. (for LW-P1)
- **LW-4** For an open document, the reader sees its versions, newest first, each with the passage it first applies to (passage 0 is before the first passage), and can open each one exactly.
  Where there is only one, the list says that there are no earlier versions. (for LW-P1)
- **LW-5** A document is rendered as Markdown or as plain text according to its media type. (not built)
  Without it, a document written in Markdown could be shown without the headings that a screen reader moves by. (for LW-P7)
- **LW-13** A passage with no documents to show says that, and points to the way back to the story. (for LW-P4)
- **LW-27** If the text of a version was erased or cannot be read, the open document says which of the two it is.
  Without it, the document would look empty. (for LW-P4)
- **LW-35** If the text of a version is empty, the open document says so.
  Without it, nobody could tell an empty document from one that is not shown. (for LW-P4)

### Navigation

- **LW-2** Opened without a passage, the archive finds the latest one once, shows it, and the address then names that passage.
  Without it, a reload after the next passage would show other documents. (for LW-P3)
- **LW-7** The selected passage, document and version live in the address, survive a reload, and open the same selection for the same account elsewhere. (for LW-P3)
- **LW-8** Each new selection is a browser history entry, so Back and Forward move between selections. (for LW-P3)
- **LW-9** The archive links back to the story's current passage in one step. (for LW-P3)

- **LW-38** In a window too narrow to show the list and a document side by side, an open document takes the place of the list, with a link back to the list.
  Without it, a tapped document stands below the whole list, and nothing seems to happen. (for LW-P7)

### Reading and failure

- **LW-10** The first view is read on the server and rendered with the page; the browser does not read it again.
  A read that failed there is left to the browser. (for LW-P8)
- **LW-11** While a region (the passages, the documents, the open document, its history) or the latest passage is loading, its place says so, with a name for assistive technology, and is never shown as empty. (for LW-P4, LW-P7)
- **LW-12** If a read still fails after the retry of the [session scope](../authn/REQUIREMENTS.md) (AW-20), for a reason that another try can help, its region shows an alert with a retry ([DS-54](../design-system/REQUIREMENTS.md) keeps the focus on it), and the other regions stay usable. (for LW-P4)
- **LW-29** If a refresh of the passages or a further page of a list fails, for whatever reason, what was read before stays, with a notice of what is missing. (for LW-P4)
- **LW-14** If a read answers not found, or the address is not valid, such as a document without its version or with an empty one, the screen says that this is not available.
  It offers the latest passage where one can exist, and no retry, which could not succeed. (for LW-P4)
- **LW-24** If showing a document's text breaks, the region says that this version cannot be shown, and the rest of the archive stays usable, other versions included.
  The defect is reported once to the browser ([DS-55](../design-system/REQUIREMENTS.md)), where [Web](../../../apps/web/REQUIREMENTS.md) (WEB-51) hears of it. (for LW-P4)
- **LW-37** A document as large as may be written ([DC-84](../../platform/document-collections/REQUIREMENTS.md#bounds)) is opened whole, whatever characters it holds. (for LW-P1)
- **LW-15** A response for an earlier selection never replaces what is shown for the current one. (for LW-P1)
- **LW-16** The passages and the documents are read a page at a time, since [no read is unbounded](../../../docs/system/performance-and-capacity.md#invariants), and each further page when the reader asks for it.
  Without a way to ask, what lies beyond the first page could not be reached. (for LW-P1)
- **LW-41** For a story that has a setup, the archive opens at passage 0 while there is no later one, instead of saying that there is none (LW-30), calls that place the setup, and offers it beside the passages afterwards. (not built)
  Without it, the documents could not be read before the first passage. (for LW-P1, LW-P4)
- **LW-42** Until the story begins, passage 0 is read again when the reader comes back to the page, LW-31 notwithstanding, because another setup may have taken its place. (not built) (for LW-P1, LW-P4)
- **LW-30** A story without a passage says that it has none yet, without calling anything unavailable; the list of passages, which grows, is read again when the reader comes back to the page.
  Without it, an open archive would go on saying that there is no passage, or miss the newest ones. (for LW-P4)
- **LW-31** The documents as of a passage, a version and its history, whose content cannot change, are not read again while they are on the screen. (no reason found)

### Accessibility

- **LW-17** The screen has one heading outline and is fully operable by keyboard in a viewport 320 CSS pixels wide. (demonstration) (for LW-P7)
- **LW-28** When another version of the open document is chosen, its history stays until the one as of the new passage is read, so that the chosen link keeps the keyboard focus.
  After the last page of a list, the focus goes to the heading of the documents or to the choice of passage ([DS-53](../design-system/REQUIREMENTS.md)). (for LW-P7)
- **LW-39** When the reader opens a document, the focus goes to its heading once shown; on going back to the list, to that document's link, or to the heading of the documents where the list has no link for it.
  Without it, a keyboard or screen reader user loses their place. (for LW-P7)
- **LW-40** A document that is shown after the reader has moved the focus elsewhere does not take it.
  Without it, a slow read pulls the reader away from what they went on to. (for LW-P7)
- **LW-36** When "Try again" succeeds, the keyboard focus stays in the region that was read. (not built)
  Without it, the focus is lost with the button, and a keyboard user starts again at the top of the page. (for LW-P7)
- **LW-32** The current document and version are marked as current for assistive technology, and no other is.
  Without it, only the look of the link would tell which one is open. (for LW-P7)
- **LW-33** The names of documents and folders, which the Storyteller wrote, are shown in the direction of their own text. (for LW-P7)
- **LW-18** The screen's controls are the design system's primitives, and its links use the link token. (inspection)
  Without it, they could miss the keyboard operation, the visible focus and the reader's settings that the [design system](../design-system/REQUIREMENTS.md) provides. (for LW-P7)

### Public surface

- **LW-21** `@offscreen/library-web` exports at runtime exactly `ArchiveScreen`, and `@offscreen/library-web/server` exactly `loadArchive`.
  Without it, a page could build archive logic of its own on a part of the inside. (for LW-P8)

## Services

None: a web package is made of screens, components, hooks and plain modules, and has no service class.

## Files

Library Web is exactly these files ([what this section is](../../../.agents/rules/service-structure.md#the-file-list), [the kinds of a web package](../../../.agents/rules/stack-web.md#web-package-shape)).

| Folder        | Holds                                            | May import from               |
| ------------- | ------------------------------------------------ | ----------------------------- |
| `screens/`    | What the archive page mounts                     | `components/`, `hooks/`, `./` |
| `components/` | The regions and parts of the archive screen      | `hooks/`, `./`                |
| `hooks/`      | The archive's effects                            | `./`                          |
| `server/`     | The server-only first read an archive route asks | `./`                          |
| `./`          | The public entry and the plain modules           | `screens/`                    |

| File                              | Its job                                                                                                                                                                                                 | Must not hold                                                                                                         |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `index.ts`                        | The root entry: exports exactly `ArchiveScreen` (LW-21).                                                                                                                                                | Anything but exports                                                                                                  |
| `address.ts`                      | What the page's address means: the selection it names or that it is not valid, the addresses of the story and the archive, and the history entry for a new selection (LW-7 to LW-9, LW-14).             | What a read's failure means (`refusals.ts`)                                                                           |
| `queries.ts`                      | The archive reads as TanStack Query options with their cache keys, the browser's transport for them and which of them stay fresh for the visit (LW-1, LW-3, LW-4, LW-16, LW-19, LW-20, LW-30, LW-31).   | What a refusal means for the screen (`refusals.ts`) or the retry of a failed read ([AW-20](../authn/REQUIREMENTS.md)) |
| `refusals.ts`                     | Which failures mean that what the address names is not available (LW-14).                                                                                                                               | What the screen shows for it (`components/not-available.tsx`)                                                         |
| `components/document-list.tsx`    | The documents region: its loading, failure, empty and listed states and the further pages, its place given up in a narrow window (LW-11 to LW-13, LW-16, LW-28, LW-29, LW-36, LW-38, LW-39).            | How paths become folders (`components/document-tree.tsx`)                                                             |
| `components/document-tree.tsx`    | The listed documents as a tree of their paths, each a selection link, the open one marked current (LW-1, LW-26, LW-32, LW-33, LW-39).                                                                   | The read or its states (`components/document-list.tsx`)                                                               |
| `components/latest-passage.tsx`   | An archive opened without a passage: finding the latest one, failing to, or a story with no passages yet (LW-2, LW-11, LW-12, LW-14, LW-30, LW-36, LW-41).                                              | How the address comes to name the passage (`hooks/use-passage-in-address.ts`)                                         |
| `components/not-available.tsx`    | What the screen shows for something that is not available, with the latest passage offered where one can exist (LW-14).                                                                                 | Which failure leads here (`refusals.ts`)                                                                              |
| `components/open-document.tsx`    | The open version: loading and failure, Markdown or plain text, the notice for erased or corrupt text, and its boundary (LW-5, LW-11, LW-12, LW-24, LW-27, LW-33, LW-35, LW-36, LW-39).                  | The version list (`components/version-history.tsx`)                                                                   |
| `components/passage-picker.tsx`   | The passages region: choosing the passage, older passages on request, the latest passage, loading and failure (LW-3, LW-11, LW-12, LW-16, LW-28, LW-29, LW-36, LW-41).                                  | The meaning of the address (`address.ts`)                                                                             |
| `components/selection-link.tsx`   | A real link to another selection that a plain click follows by changing only the address (LW-8, LW-32).                                                                                                 | Which address a selection has (`address.ts`)                                                                          |
| `components/version-history.tsx`  | The history region: the open document's versions, newest first, and that there are no earlier ones (LW-4, LW-11, LW-12, LW-28, LW-36).                                                                  | The version's text (`components/open-document.tsx`)                                                                   |
| `hooks/use-document-focus.ts`     | Moves the focus to an opened document's heading, and back to its link in the list when it is closed (LW-39, LW-40).                                                                                     | Which document is open (`address.ts`)                                                                                 |
| `hooks/use-passage-in-address.ts` | Names the passage found as the latest in the address, in place of the address without one (LW-2).                                                                                                       | Finding the latest passage (`components/latest-passage.tsx`)                                                          |
| `screens/archive-screen.tsx`      | What the archive page mounts: the heading and the link back to the story, the reads of a passage, the way back to the list, not available when refused (LW-7, LW-9, LW-12, LW-14, LW-15, LW-17, LW-38). | A region's own states (the files in `components/`)                                                                    |
| `server/archive-loader.ts`        | `loadArchive`: the first view read on the server, once each, as the state that fills the scope's cache, or the address of the latest passage (LW-2, LW-10).                                             | A retry, which is the browser's ([AW-20](../authn/REQUIREMENTS.md))                                                   |
| `server/index.ts`                 | The `server` entry: exports exactly `loadArchive` (LW-21).                                                                                                                                              | Anything but exports                                                                                                  |

## Owned data

None: nothing is stored; the browser holds what was read only in the memory of the open page (LW-20, LW-34).

## Invariants

- **LW-19** Reading the archive changes nothing, starts no work and spends nothing: the screen sends only reads. (for LW-P5)
- **LW-20** Every read is sent and kept under the account that opened the page; when one is refused because the session changed, the archive leaves the screen and the cache at once ([AW-17](../authn/REQUIREMENTS.md)). (for LW-P6)
- **LW-34** Nothing from the archive is written to browser storage. (inspection) (for LW-P6)

## Bounds

None: the size of a page of a list is the API's, and the deadline and size of an answer are [web-http's](../http/REQUIREMENTS.md#bounds).

## Best effort

None: whatever the screen could not read or show, it says so.

## Concerns

| Concern                   | Answer                                                                                                                                 |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Authorization             | LW-14, LW-20: who may read what is decided by the API ([SP-96](../../domain/story-play/REQUIREMENTS.md))                               |
| Untrusted input           | LW-14 for the address, LW-24 and LW-33 for what the Storyteller wrote; [document-viewer](../document-viewer/REQUIREMENTS.md) for texts |
| Secrets and personal data | LW-1, LW-20, LW-34                                                                                                                     |
| Concurrent calls          | LW-15                                                                                                                                  |
| Repetition and retry      | LW-12, LW-19: only reads are sent, so a second one does no harm                                                                        |
| A dependency fails        | LW-10, LW-12, LW-14, LW-24, LW-29                                                                                                      |
| Atomicity                 | None: nothing is written.                                                                                                              |
| Retention and erasure     | LW-20, LW-27, LW-34 and an [open question](#for-the-tech-lead-to-find-out)                                                             |
| Telemetry                 | LW-24: the package logs nothing; Web records a defect by its class alone.                                                              |
| Paid or external calls    | None: only the product's own API is read (LW-19).                                                                                      |

## Not required

- Editing documents, or a file browser over the Library's storage ([library and workbench, not required](../../../docs/product/storyteller/library-and-workbench.md#not-required)): the archive lists documents as the API presents them.
- Searching documents: no product page asks for it.
- Reference material a story draws on but does not own: it is not part of the story's Library.
- The button that reads a further page, its wait and its focus while it waits: the [design system](../design-system/REQUIREMENTS.md) (DS-52, DS-53).
- Deciding when a failed read is sent again by itself, and how long a read counts as fresh: the [session scope](../authn/REQUIREMENTS.md) (AW-20).
- Showing the archive's link only where the archive answers: [story-play-web](../story-play/REQUIREMENTS.md) (SPW-4).

## Open questions

### Defects to fix

- **Defect:** when "Try again" succeeds, the button goes away with the keyboard focus, and nothing puts the focus anywhere. That holds for every region of the archive, and for every other screen that uses the [design system's](../design-system/REQUIREMENTS.md) first read (DS-54). Recommended: solve it there once. Decides: the tech lead, how. Waits: LW-P7, LW-36.
- **Defect:** opening an old version of a document takes the whole archive back to the passage of that version, so the later versions leave the list, and choosing another passage closes the document. Decides: the tech lead, how. Waits: LW-4 ([#377](https://github.com/DenisSkulovic/offscreen-rpg/issues/377)).
- **Defect:** each press brings only 20 more passages and none can be asked for by its number, so in a story of 400 passages the tenth needs 19 presses and is then one of hundreds of bare numbers. Decides: the tech lead, how. Waits: LW-3, LW-16 ([#377](https://github.com/DenisSkulovic/offscreen-rpg/issues/377)).
- **Defect:** the part that formats documents is loaded before one is opened, which makes the archive the heaviest page. Decides: the tech lead, how. Waits: LW-P1 ([#377](https://github.com/DenisSkulovic/offscreen-rpg/issues/377)).

### Questions for the owner

- **Needs clarification:** should a reader see which documents the Storyteller has at hand? The list marks them "(at hand)". No product page asks for the mark, nothing on the screen explains it, and [reading a story never discloses how the Storyteller works](../../../docs/system/privacy-and-data-lifecycle.md#what-a-response-carries). Recommended: leave the mark out of the archive. Decides: the owner, because something visible would go. Waits: LW-26.

### For the tech lead to find out

- **Needs clarification:** what tells Markdown from plain text? Story Play stores every document of a story as `text/plain`, also one named `characters/keeper.md`, so following the media type as LW-5 says would show them all as plain text. Today a name that ends in `.md` decides, and any other document is shown as plain text. Recommended: Story Play stores the true type and returns it with the document. Decides: the tech lead. Waits: LW-5.
- **Needs clarification:** what goes wrong if a document is read again? Not reading it again saves requests, and no page asks for that. But a text can be erased later ([DC-66](../../platform/document-collections/REQUIREMENTS.md), not built), and a page that is open then goes on showing it. Recommended: decide it together with erasure. Decides: the tech lead. Waits: LW-31.
