# @offscreen/document-viewer

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

Read-only rendering of one Markdown document, whole or as a range, with sanitized links.

## Entry points

| Entry                        | Contents                            |
| ---------------------------- | ----------------------------------- |
| `@offscreen/document-viewer` | `DocumentViewer` and its props type |

## Where to start

- `src/document-viewer.tsx`: the viewer and its range display.
- `src/markdown-mode.tsx`: Markdown rendering through `react-markdown` without raw HTML; native links only to `https:` URLs and in-document fragments; headings placed below the caller's `headingLevel`, with `user-content-` identifiers from `rehype-slug`.
- `src/preformatted.tsx`: the one keyboard-reachable scrolling block for code and plain text.

## Development

`pnpm test:unit --filter=@offscreen/document-viewer` runs the specification tests in `test/document-viewer.test.tsx`, titled by the `DV` IDs they prove; expected failures mark `(not built)` statements. DV-8 (reflow) needs the browser suite the design system's conformance introduces.

## Known gaps

DV-8 (reflow at 320 px and 200 % text) waits for a browser suite; jsdom cannot lay out text.
