# @offscreen/document-viewer

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

Read-only rendering of one Markdown document, whole or as a range, with sanitized links.

## Entry points

| Entry                        | Contents                            |
| ---------------------------- | ----------------------------------- |
| `@offscreen/document-viewer` | `DocumentViewer` and its props type |

## Where to start

Every file and its job: [REQUIREMENTS.md, Files](REQUIREMENTS.md#files).

## Development

`pnpm test:unit --filter=@offscreen/document-viewer` runs the specification tests, each beside the file it proves (the export test is in `test/public/`) and titled by the `DV` IDs they prove; expected failures mark `(not built)` statements. DV-8 (reflow) needs the browser suite the design system's conformance introduces.

## Known gaps

DV-8 (reflow at 320 px and 200 % text) waits for a browser suite; jsdom cannot lay out text.
