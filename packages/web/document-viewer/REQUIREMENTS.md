# Document Viewer requirements

Component requirements of `@offscreen/document-viewer`, ID prefix `DV`. **Owns:** safe, accessible, read-only rendering of one document's text, as Markdown or plain text, whole or as a fragment, and the display of the state its caller reports. **Does not own:** fetching, choosing or authorizing the document (the calling package, today [library-web](../library/REQUIREMENTS.md)); the tokens and typography it is styled with ([design system](../design-system/REQUIREMENTS.md)); what a document contains ([library and workbench](../../../docs/product/storyteller/library-and-workbench.md)). The files are listed under [Files](#files); development notes are in the [README](README.md).

## Purpose

Show a Storyteller-written document so a reader can read it comfortably and nothing in it can act on the reader's behalf. Consumer: library-web's story archive.

## Required behavior

**Untrusted content.** Constrained by [trust boundaries](../../../docs/system/security-boundaries.md#trust-boundaries): model output is untrusted input.

- **DV-1** Raw HTML in a Markdown body never becomes markup and never runs; plain-text mode shows the body exactly as given, markup included.
- **DV-2** Rendering a document makes no network request: an image is shown as its alternative text, never loaded ([who sees a story](../../../docs/product/policies/privacy-and-data.md#who-sees-a-story)).
- **DV-3** Only an absolute `https:` link, or a fragment link within the document, is a link. Any other target (another scheme, a relative or malformed URL) renders as plain text.
- **DV-4** An external link opens in a new browsing context without a referrer and without access to the opening page.

**Reading.** Constrained by [accessibility](../../../docs/product/policies/accessibility.md#required-behavior) (WCAG 2.2 AA) and the [stack's accessibility rule](../../../.agents/rules/web-interface.md#accessibility).

- **DV-5** A link is a native link: announced as a link, reachable and activated by keyboard, with visible focus.
- **DV-6** The document's headings start one level below the heading level the caller names, and never above it, so the page keeps one heading outline.
- **DV-7** A fragment link reaches the heading it names. Heading identifiers derived from the document are prefixed so they never collide with the host page's identifiers.
- **DV-8** At a 320 CSS pixel wide viewport and at 200 % text size, prose wraps without horizontal scrolling; only a preformatted block or plain-text body may scroll, inside its own region, which is reachable by keyboard. (not built)
- **DV-9** The viewer is styled only with the design system's semantic tokens and typography, so it follows the reader's display settings. (inspection)

**Fragments and states.** Constrained by the [stack's remote-data states](../../../.agents/rules/stack-web.md#components).

- **DV-10** A fragment of a longer document is labelled as part of a longer document, and says that more follows when the caller reports a continuation.
- **DV-11** While the caller reports loading, the viewer shows and politely announces that the document is loading, and shows no document text.
- **DV-12** When the caller reports a failure, the viewer shows it as an alert; when it reports empty or unavailable, it says so (with the caller's reason when given), never as loading and never as an empty document.

## Files

Document Viewer is exactly these files ([what this section is](../../../.agents/rules/service-structure.md#the-file-list), [the kinds of a web package](../../../.agents/rules/stack-web.md#web-package-shape)).

| Folder        | Holds                                                  | May import from |
| ------------- | ------------------------------------------------------ | --------------- |
| `components/` | The viewer and the parts that render a document's text | none            |
| `./`          | The public entry                                       | `components/`   |

| File                             | Its job                                                                                                                                            | Must not hold                                                                                           |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `index.ts`                       | The root entry: exports exactly `DocumentViewer` and its props type (DV-15).                                                                       | Anything but exports                                                                                    |
| `components/document-viewer.tsx` | The labelled viewer: which state it shows, the fragment markers and the plain-text body with its line numbers (DV-1, DV-8, DV-10 to DV-12, DV-14). | How Markdown is rendered or what may be a link (`components/markdown-mode.tsx`)                         |
| `components/markdown-mode.tsx`   | Renders a Markdown body without raw HTML, images or unsafe links, with headings and fragment identifiers that fit the host page (DV-1 to DV-7).    | The viewer's states or fragment markers (`components/document-viewer.tsx`)                              |
| `components/preformatted.tsx`    | The one scrolling block for code and plain text, reachable by keyboard (DV-8).                                                                     | Line numbers or what the block shows (`components/document-viewer.tsx`, `components/markdown-mode.tsx`) |

## Invariants

- **DV-13** The viewer fetches nothing, stores nothing in the browser and depends on no other `@offscreen` package. (inspection)
- **DV-14** The viewer renders in a Server Component as well as in a Client Component; it holds no state of its own.
- **DV-15** `@offscreen/document-viewer` exports exactly `DocumentViewer` at runtime, and nothing else.

## Not required

- Editing, annotating or searching a document: no product page asks for it ([library and workbench, not required](../../../docs/product/storyteller/library-and-workbench.md#not-required)).
- Showing images: documents are read as text.
- Choosing the rendering mode: the caller passes it from the document's media type.
- Paging through a long document: the caller requests the range.
