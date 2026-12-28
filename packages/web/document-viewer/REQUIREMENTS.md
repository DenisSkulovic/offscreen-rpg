# packages/web/document-viewer requirements

- **ID prefix:** `DV`
- **Kind:** web package
- **Owns:** safe, accessible, read-only rendering of one document's text, as Markdown or plain text, whole or as a fragment, and the display of the state its caller reports.
- **Does not own:** fetching, choosing or authorizing the document (the calling package, today [library-web](../library/REQUIREMENTS.md)), the tokens and typography it is styled with ([design system](../design-system/REQUIREMENTS.md)), what a document contains ([library and workbench](../../../docs/product/storyteller/library-and-workbench.md)).

## Purpose

The viewer shows a document whose author is not trusted, such as a model, so that a reader can read it comfortably and nothing in it can act on the reader's behalf.
Consumers: `@offscreen/library-web` (the story archive).

## Promises

- **DV-P1** **A document does nothing by itself.** Whoever wrote it and whatever it holds, showing it runs nothing, contacts nobody and leaves nothing behind in the browser. Only a link that the reader follows leads anywhere, and only to a web address or within the same document.
  For: [model output is untrusted](../../../docs/system/security-boundaries.md#trust-boundaries), [who sees a story](../../../docs/product/policies/privacy-and-data.md#who-sees-a-story).
- **DV-P2** **Everyone can read it.** A document can be read and its links followed by keyboard, with a screen reader, in a narrow window, with large text and in the reader's own colors.
  For: [accessibility](../../../docs/product/policies/accessibility.md#required-behavior), [settings](../../../docs/product/experience/settings.md#personal-settings).
- **DV-P3** **No words go missing in silence.** Where a picture, the rest of a longer document or its whole text is not shown, the viewer says so. A line that reads as a link definition is still lost without notice, which is a defect. A link that is refused keeps its words, but not the address it led to.
  For: [nothing hides text](../../../docs/product/policies/accessibility.md#invariants), [loading and errors are shown as such](../../../docs/product/experience/story-context.md#states), [Document Collections](../../platform/document-collections/REQUIREMENTS.md) (DC-P1).
- **DV-P4** **Ready for any page.** Any page of the product can show a document with this part and needs nothing else for it. The text comes with the page and does not wait for scripts.
  For: [library-web](../library/REQUIREMENTS.md) (LW-10), [the only Markdown renderer](../../../.agents/rules/web-interface.md#untrusted-content-and-the-browser).

## Interface

### Offers

| Name                  | Kind      | Statements                    |
| --------------------- | --------- | ----------------------------- |
| `DocumentViewer`      | component | DV-1 to DV-14, DV-16 to DV-24 |
| `DocumentViewerProps` | type      | DV-6, DV-10 to DV-12          |

### Errors

None: the viewer refuses no text; a defect while it renders reaches the error boundary of its caller ([LW-24](../library/REQUIREMENTS.md)).

### Configuration

None: the viewer reads no setting; what it shows and how arrives with each call.

## Required behavior

### Untrusted content

- **DV-1** Raw HTML in a Markdown body never becomes markup and never runs; plain-text mode shows the body exactly as given, markup included. (for DV-P1, DV-P3)
- **DV-18** Raw HTML in a Markdown body, its tags and comments included, and words that only look like it, such as `<The Tower>`, are shown as the text they are; a block of it keeps its line breaks. (for DV-P3)
- **DV-2** The viewer makes no network request: an image is shown as its alternative text, marked as an image, and never loaded.
  Without it, the address of a picture could tell somebody outside that the document is being read. (for DV-P1, DV-P3)
- **DV-3** Only an absolute `https:` link, or a fragment link within the document, is a link; any other target (another scheme, a relative or malformed URL) renders as plain text.
  Without it, a click could run a script. (for DV-P1)
- **DV-4** An external link opens in a new browsing context without a referrer and without access to the opening page.
  Without it, the page outside could learn which site the reader came from, or replace the page behind it. (for DV-P1)
- **DV-16** The identifiers of a document's headings carry a prefix, so that they never collide with those of the host page.
  Without it, a heading could take the place of a part of the page that is found by its identifier. (for DV-P1)

### Reading

- **DV-5** A link is a native link: announced as a link, reached and activated by keyboard, with visible focus, which it keeps when the viewer is drawn again. (for DV-P2)
- **DV-6** The document's headings start one level below the heading level that the caller names, and never above it.
  Without it, a reader who moves by headings would take parts of the document for parts of the page. (for DV-P2)
- **DV-7** A fragment link reaches the heading it names, also when it is written in another letter case or percent-encoded. (for DV-P2)
- **DV-8** In a viewport 320 CSS pixels wide and at 200 % text size, prose wraps without horizontal scrolling. (demonstration) (for DV-P2)
- **DV-17** The long lines of a preformatted block and of a plain-text body wrap, so that each is read from its beginning without scrolling sideways.
  Without it, the rest of a long line that runs from right to left would be out of reach. (for DV-P2, DV-P3)
- **DV-19** Each paragraph, heading and list item of a Markdown document, and each line of a code block or a plain text, is shown in the direction of its own text ([web interface](../../../.agents/rules/web-interface.md#accessibility)).
  Without it, Arabic or Hebrew stands on the wrong side, with its punctuation in the wrong place. (for DV-P2)
- **DV-22** The parts of a Markdown document are told apart by eye: paragraphs stand apart, a quote is set in beside a bar, code is fixed-width on its own ground, and a heading stands out.
  Without it, a reader could not tell the parts from one another. (for DV-P2)
- **DV-23** Each item of a list carries its bullet or number, and a list inside a list is indented.
  Without it, items would run together, and some screen readers would no longer announce a list. (for DV-P2)
- **DV-24** A bullet, number or quote bar stands on the side where its words outside code begin. (not built)
  Without it, the mark of an Arabic or Hebrew text would stand at its end or outside the page. (for DV-P2)
- **DV-9** The viewer is styled only with the design system's semantic tokens and typography. (inspection)
  Without it, a document would not follow the reader's colors and text size. (for DV-P2)
- **DV-20** Each line of a plain text that has more than one is numbered; the numbers are neither read aloud nor copied. (inspection) (no reason found)

### Fragments and states

- **DV-10** A fragment of a longer document is labelled as that, and says that more follows when the caller reports a continuation. (for DV-P3)
- **DV-11** While the caller reports loading, the viewer shows and politely announces that the document is loading, and shows no document text. (for DV-P2, DV-P3)
- **DV-12** When the caller reports a failure, the viewer shows it as an alert; when it reports empty or unavailable, it says so, with the caller's reason when given, never as loading and never as an empty document. (for DV-P3)

### Public surface

- **DV-14** The viewer renders completely on the server, in a Server Component as well as in a Client Component.
  Without it, a document would appear only after the page's scripts have run, or its renderer would always be sent to the reader's device ([less JavaScript first](../../../.agents/rules/web-interface.md#performance)). (for DV-P4)
- **DV-15** `@offscreen/document-viewer` exports at runtime exactly `DocumentViewer`, and nothing else.
  Without it, another package could build on a part of the inside. (for DV-P4)

## Services

None: a web package is made of components and plain modules, and has no service class.

## Files

Document Viewer is exactly these files ([what this section is](../../../.agents/rules/service-structure.md#the-file-list), [the kinds of a web package](../../../.agents/rules/stack-web.md#web-package-shape)).

| Folder        | Holds                                                  | May import from |
| ------------- | ------------------------------------------------------ | --------------- |
| `components/` | The viewer and the parts that render a document's text | `./`            |
| `./`          | The public entry and the plain modules                 | `components/`   |

| File                             | Its job                                                                                                                                                                | Must not hold                                                                                           |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `index.ts`                       | The root entry: exports exactly `DocumentViewer` and its props type (DV-15).                                                                                           | Anything but exports                                                                                    |
| `components/document-viewer.tsx` | The labelled viewer: which state it shows, the fragment markers and the plain-text body with its line numbers (DV-1, DV-8, DV-10 to DV-12, DV-14, DV-19, DV-20).       | How Markdown is rendered or what may be a link (`components/markdown-mode.tsx`)                         |
| `components/markdown-mode.tsx`   | Renders a Markdown body without raw HTML, images or unsafe links, with headings and fragment identifiers that fit the host page (DV-1 to DV-7, DV-16, DV-22 to DV-24). | The viewer's states or fragment markers (`components/document-viewer.tsx`)                              |
| `markdown-tree.ts`               | What is changed in a parsed Markdown body before it is drawn: raw HTML becomes text, and each block and code line gets its direction (DV-18, DV-19, DV-24).            | React, styling or what may be a link (`components/markdown-mode.tsx`)                                   |
| `components/preformatted.tsx`    | The one block for code and plain text, whose long lines wrap (DV-17).                                                                                                  | Line numbers or what the block shows (`components/document-viewer.tsx`, `components/markdown-mode.tsx`) |

## Owned data

None: the viewer stores nothing (DV-13); its caller holds the text.

## Invariants

- **DV-13** The viewer stores nothing in the browser. (inspection)
  Without it, private text could stay there after the person has signed out. (for DV-P1)
- **DV-21** The viewer depends on no other `@offscreen` package at runtime and holds no state of its own. (inspection)
  Without it, a page would take in other parts with it, or could not render it in a Server Component. (for DV-P4)

## Bounds

None: the viewer shows the whole text that it is given; how long a document may be is decided where it is stored ([Document Collections](../../platform/document-collections/REQUIREMENTS.md#bounds)).

## Best effort

None: one call renders one text, and nothing is done beside it.

## Concerns

| Concern                   | Answer                                                                                                 |
| ------------------------- | ------------------------------------------------------------------------------------------------------ |
| Authorization             | None: the viewer shows what it is given; the caller has it from a read that was authorized.            |
| Untrusted input           | DV-1 to DV-4, DV-16, DV-18                                                                             |
| Secrets and personal data | DV-2, DV-4, DV-13                                                                                      |
| Concurrent calls          | None: two viewers share nothing (DV-21).                                                               |
| Repetition and retry      | None: the same text renders the same way, and a retry is the caller's.                                 |
| A dependency fails        | DV-11, DV-12: the viewer calls nothing, and shows the failure that its caller reports.                 |
| Atomicity                 | None: nothing is written.                                                                              |
| Retention and erasure     | None: nothing is stored; the caller says that a text was erased ([LW-27](../library/REQUIREMENTS.md)). |
| Telemetry                 | None: the viewer logs nothing.                                                                         |
| Paid or external calls    | None: it makes no request (DV-2).                                                                      |

## Not required

- Editing, annotating or searching a document: no product page asks for it ([library and workbench, not required](../../../docs/product/storyteller/library-and-workbench.md#not-required)).
- Showing images: documents are read as text.
- Choosing the rendering mode: the caller passes it.
- Paging through a long document: the caller requests the range.

## Open questions

### Defects to fix

- **Defect:** where a quote or a list item holds no words outside a code block, such as a quote of Hebrew code alone, its bar, bullet or number stands on the left. So does the bar of a quote that begins with Hebrew code and goes on in English. The code itself runs the right way. Recommended: take the direction from the code where there is nothing else. Decides: the tech lead, when. Waits: DV-24.
- **Defect:** a line that Markdown reads as a link definition, such as `[Note]: hello`, is not shown, and the reader is not told. DV-18 does not cover it: it is no raw HTML. Recommended: show a definition that no link uses as the text it is. Decides: the tech lead, when. Waits: DV-P3.

### Questions for the owner

No question about a person, money or the product was found.

### For the tech lead to find out

- **Needs clarification:** who needs the fragment and the states? The archive passes a whole text that has arrived, or says that it is `empty` ([LW-35](../library/REQUIREMENTS.md)), and shows loading, failure and an unavailable document itself, so nobody uses the fragment, `loading`, `error` or `unavailable`. Recommended: decide it when a long document is first read in parts, and until then keep one owner for each state. Decides: the tech lead. Waits: DV-10 to DV-12.
- **Needs clarification:** what goes wrong without these two? The numbers of the lines, which nobody refers to, and the address of an image, which is shown when it has no alternative text and which no statement asks for. Decides: the tech lead. Waits: DV-20.
- **Needs clarification:** may a document hold a table? The viewer knows only basic Markdown, so the rows of a table run together as one paragraph with bars. The Storyteller is told to write Markdown and nothing about tables, and the starter content holds none; nobody has looked at stored documents. Recommended: show tables, which takes a Markdown extension as a new dependency. Decides: the owner, the dependency. Waits: a statement about it.
- **Needs clarification:** is a document readable when only the text is enlarged to 200 %? The page checks of [Web](../../../apps/web/REQUIREMENTS.md) open the archive with a document at 320 pixels and at 200 % zoom, not with larger text alone. Decides: the tech lead. Waits: DV-8.
