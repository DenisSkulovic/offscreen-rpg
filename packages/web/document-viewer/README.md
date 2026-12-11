# @offscreen/document-viewer

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

Read-only rendering of one Markdown document, whole or as a range, with sanitized links.

## Entry points

| Entry                        | Contents                                                                              |
| ---------------------------- | ------------------------------------------------------------------------------------- |
| `@offscreen/document-viewer` | `DocumentViewer` and its props and range types; `MarkdownBody`; `sanitizeMarkdownUrl` |

## Where to start

- `src/document-viewer.tsx`: the viewer and its range display.
- `src/markdown-mode.tsx`: Markdown rendering through `react-markdown`; `sanitizeMarkdownUrl` allows only `https:` URLs and in-page `#` links.

## Development

`pnpm --filter @offscreen/document-viewer test` runs the specification tests in `test/document-viewer.test.tsx`, titled by the `DV` IDs they prove; expected failures mark `(not built)` statements. DV-8 (reflow) needs the browser suite the design system's conformance introduces.

## Known gaps

`MarkdownBody` and `sanitizeMarkdownUrl` are exported but have no consumer outside the package; conformance removes them from the public entry. The `document-viewer*` class names are defined nowhere.
