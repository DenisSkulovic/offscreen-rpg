# Library screen requirements

Component requirements of `@offscreen/library-web`, ID prefix `LW`. **Owns:** the story archive screen: browsing a story's committed Library documents as of one passage, a document's version history, and what the screen shows while it reads, fails or is refused. **Does not own:** which documents a reader may see and their classification ([Story Play](../../domain/story-play/REQUIREMENTS.md), [Document Collections](../../platform/document-collections/REQUIREMENTS.md)); rendering a document's text ([document-viewer](../document-viewer/REQUIREMENTS.md)); the session fence ([AW-15 to AW-21](../authn/REQUIREMENTS.md)); the transport ([web-http](../http/REQUIREMENTS.md)). The files are listed [below](#files); development notes are in the [README](README.md).

## Purpose

Let a participant explore their story's committed supporting documents and their history, exactly as they were at any passage, without that exploration changing anything ([what participants see](../../../docs/product/storyteller/library-and-workbench.md#what-participants-see)). Consumer: the archive page of `apps/web`.

## Required behavior

**What the archive shows.** Constrained by [what participants see](../../../docs/product/storyteller/library-and-workbench.md#what-participants-see) and [history](../../../docs/product/story/continuity-and-history.md#history).

- **LW-1** The archive shows a story's committed documents as of one passage, as the API returns them; it never shows a draft or anything from the Storyteller's workspace.
- **LW-2** Opened without a passage, the archive resolves the latest one once, and the address then names that passage, so a reload never moves to a newer one.
- **LW-3** The reader can choose any earlier passage and see the documents as they were then, including documents deleted since.
- **LW-4** For an open document, the reader can list its versions, each by its version id and the passage it first applies to (passage 0 is before the first passage), and open any version exactly.
- **LW-5** A document is rendered as Markdown or as plain text according to its media type. (not built: the document read carries no media type, so a path ending in `.md` renders as Markdown and anything else as plain text)
- **LW-6** A spoiler-sensitive document version stays hidden until the reader deliberately chooses to reveal it for that story. (not built: the archive read carries no classification)

**Navigation.** Constrained by the [stack's state table](../../../.agents/rules/stack-web.md#state-and-data): navigable state lives in the URL.

- **LW-7** The selected passage, document and version live in the address, survive a reload and can be shared within the same account.
- **LW-8** Each new selection is a browser history entry, so Back and Forward move between selections. (unverified: proven only against a stand-in for Next's navigation; a browser case for Back and Forward is not run)
- **LW-9** The archive links back to the story's current passage in one step.

**Reading and failure.** Constrained by the [stack's remote-data states](../../../.agents/rules/stack-web.md#components), [story context states](../../../docs/product/experience/story-context.md#states) and [responsiveness](../../../docs/product/policies/responsiveness.md#required-behavior).

- **LW-10** The first view is read on the server and rendered with the page.
- **LW-11** While a region (the passages, the documents, the open document, its history) is loading, that region says so and is never shown as empty.
- **LW-12** If a read fails for a reason a retry can help, the region shows an alert with a retry; the other regions stay usable.
- **LW-23** A read that fails with a server error (`5xx` with the API's error body), a lost connection or a deadline is sent once more before the region reports the failure; a refusal (`4xx`) is not. The session scope does this for every read ([AW-20](../authn/REQUIREMENTS.md)).
- **LW-13** A passage with no documents says so and offers the way back to the story; a document with no earlier versions says so.
- **LW-14** When a read answers not found, or the address names something that is not valid, the screen shows that this is not available and offers the latest passage, without a retry that cannot succeed.
- **LW-15** A response for an earlier selection never replaces what is shown for the current one.
- **LW-16** Long lists (passages, documents) are read in pages that the reader extends deliberately ([history is read in pages](../../../docs/system/performance-and-capacity.md#invariants)).

**Accessibility.** Constrained by [accessibility](../../../docs/product/policies/accessibility.md#required-behavior).

- **LW-17** The screen has one heading outline, marks the current document and version as current, announces loading politely, and is fully operable by keyboard at a 320 CSS pixel wide viewport.
- **LW-18** Its controls are the design system's primitives and its links use the link token. (inspection)

**Public surface.** The package exports TypeScript source through its export map; consumers import only these entries.

- **LW-21** `@offscreen/library-web` exports at runtime exactly `ArchiveScreen`, and nothing else.
- **LW-22** `@offscreen/library-web/server` exports at runtime exactly `loadArchive`, and nothing else.

## Files

Library Web is exactly these files ([what this section is](../../../.agents/rules/service-structure.md#the-file-list), [the kinds of a web package](../../../.agents/rules/stack-web.md#web-package-shape)).

| Folder        | Holds                                            | May import from     |
| ------------- | ------------------------------------------------ | ------------------- |
| `screens/`    | What the archive page mounts                     | `components/`, `./` |
| `components/` | The regions and parts of the archive screen      | `./`                |
| `server/`     | The server-only first read an archive route asks | `./`                |
| `./`          | The public entry and the plain modules           | `screens/`          |

| File                             | Its job                                                                                                                                                                                                                                                                                     | Must not hold                                                                                                         |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `index.ts`                       | The root entry: exports exactly `ArchiveScreen` (LW-21).                                                                                                                                                                                                                                    | Anything but exports                                                                                                  |
| `address.ts`                     | What the page's address means: the selection it names or that it is not valid, the addresses of the story and the archive, and the history entry for a new selection (LW-7 to LW-9, LW-14).                                                                                                 | What a read's failure means (`refusals.ts`)                                                                           |
| `queries.ts`                     | The archive reads as TanStack Query options with their cache keys, the browser's transport for them and which of them stay fresh for the visit (LW-1, LW-3, LW-4, LW-16, LW-19, LW-20).                                                                                                     | What a refusal means for the screen (`refusals.ts`) or the retry of a failed read ([AW-20](../authn/REQUIREMENTS.md)) |
| `refusals.ts`                    | Which failures mean that what the address names is not available (LW-14).                                                                                                                                                                                                                   | What the screen shows for it (`components/not-available.tsx`)                                                         |
| `read-on-click.ts`               | Starts a read from a click without a rejected promise; the failure stays in the query's state (LW-12).                                                                                                                                                                                      | The retry button or its wording (`components/read-status.tsx`)                                                        |
| `components/document-list.tsx`   | The documents region: its loading, failure, empty and listed states and the further pages (LW-11 to LW-13, LW-16).                                                                                                                                                                          | How paths become folders (`components/document-tree.tsx`)                                                             |
| `components/document-tree.tsx`   | The listed documents as a tree of their paths, each a selection link, the open one marked current (LW-1, LW-17).                                                                                                                                                                            | The read or its states (`components/document-list.tsx`)                                                               |
| `components/not-available.tsx`   | What the screen shows for something that is not available, with the latest passage offered where one can exist (LW-14).                                                                                                                                                                     | Which failure leads here (`refusals.ts`)                                                                              |
| `components/open-document.tsx`   | The open version: its loading and failure states, Markdown or plain text, and the notice for erased or corrupt text (LW-5, LW-11, LW-12).                                                                                                                                                   | The version list (`components/version-history.tsx`)                                                                   |
| `components/passage-picker.tsx`  | The passages region: choosing the passage, older passages on request, the latest passage, loading and failure (LW-3, LW-9, LW-11, LW-12, LW-16).                                                                                                                                            | The meaning of the address (`address.ts`)                                                                             |
| `components/read-status.tsx`     | A region that is loading, a failed read with its retry, and the button for the next page (LW-11, LW-12, LW-16).                                                                                                                                                                             | Which state a read is in (the component or screen that reads)                                                         |
| `components/selection-link.tsx`  | A real link to another selection that a plain click follows by changing only the address (LW-8).                                                                                                                                                                                            | Which address a selection has (`address.ts`)                                                                          |
| `components/text-link.styles.ts` | The class names of a text link (LW-18).                                                                                                                                                                                                                                                     | Anything but class names                                                                                              |
| `components/version-history.tsx` | The history region: the open document's versions, newest first, and that there are no earlier ones (LW-4, LW-13).                                                                                                                                                                           | The version's text (`components/open-document.tsx`)                                                                   |
| `screens/archive-screen.tsx`     | What the archive page mounts: the heading and the link back to the story, the server's first read as the starting cache; reads the address, resolves the latest passage, runs the region reads and shows not available when one is refused (LW-2, LW-9, LW-10, LW-12, LW-14, LW-15, LW-17). | A region's own states (the files in `components/`)                                                                    |
| `server/load-archive.ts`         | `loadArchive`: the first view read on the server, once each, or the address of the latest passage (LW-2, LW-10).                                                                                                                                                                            | A retry, which is the browser's ([AW-20](../authn/REQUIREMENTS.md))                                                   |
| `server/index.ts`                | The `server` entry: exports exactly `loadArchive` (LW-22).                                                                                                                                                                                                                                  | Anything but exports                                                                                                  |

## Invariants

- **LW-19** Reading the archive changes nothing, starts no work and spends nothing: the screen sends only reads ([revisiting changes nothing](../../../docs/product/story/continuity-and-history.md#invariants)).
- **LW-20** Nothing from the archive is written to browser storage, and its cached reads end with the page's owner scope: when a read is refused because the session changed, the archive leaves the screen and the cache at once ([AW-17](../authn/REQUIREMENTS.md)).

## Not required

- Editing documents, or a file browser over the Library's storage ([library and workbench, not required](../../../docs/product/storyteller/library-and-workbench.md#not-required)): the archive lists documents as the API presents them.
- Searching documents: no product page asks for it.
- Reference material a story draws on but does not own: it is not part of the story's Library.
