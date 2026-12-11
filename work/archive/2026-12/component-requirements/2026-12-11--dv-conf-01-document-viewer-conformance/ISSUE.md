# DV-CONF-01 | The document viewer meets its requirement set

**Type:** Improvement (maintenance against the baseline)
**State:** Done, 2026-12-11. Squash-merged to `main`.
**Parent:** [Component requirements](../../../../open/component-requirements/EPIC.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-11 (in conversation): align the web packages' code to their sets.

## Requirements

Judged against the unchanged [document-viewer set](../../../../../packages/web/document-viewer/REQUIREMENTS.md), DV-1 to DV-14.

## Result

| Statement  | Change                                                                                                                                                                            |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DV-4, DV-5 | Links are native `<a>` elements: `https:` targets open with `noopener noreferrer`, fragments are in-page links. The scripted `role="link"` span and its state are gone.           |
| DV-6       | A required `headingLevel` prop; document headings render one level per depth below it, capped at `h6`. library-web passes `2`.                                                    |
| DV-7       | `rehype-slug` gives headings `user-content-` identifiers (GitHub's convention); fragment links are rewritten to match.                                                            |
| DV-9       | Styled with design-system token classes; the undefined `document-viewer*` class names are gone. Code and plain-text blocks share one keyboard-reachable scrolling `Preformatted`. |
| DV-14      | No state left; the viewer renders as server markup with its links.                                                                                                                |

**Removed:** `MarkdownBody`, `sanitizeMarkdownUrl` and `DocumentViewerRange` from the public entry (no outside consumer); the stateful link.

**Not built:** DV-8 (reflow at 320 px and 200 % text) waits for a browser suite.

## Verification

document-viewer 14 PASS, 1 todo; library-web 7 PASS, 3 expected failures, 4 todo, typecheck clean; eslint clean on document-viewer; `check:structure` PASS. Journey NOT RUN.
