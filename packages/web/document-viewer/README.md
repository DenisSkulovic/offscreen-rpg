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

`pnpm test:unit --filter=@offscreen/document-viewer` runs the specification tests, each beside the file it proves (the export test is in `test/public/`) and titled by the `DV` IDs they prove; expected failures mark `(not built)` statements.

## Known gaps

What is not built or not decided is under [Open questions](REQUIREMENTS.md#open-questions).
DV-8 is shown in a browser only as far as the page checks of Web go (`apps/web/e2e/pages/usable.spec.ts`): they open the archive with a document at 320 CSS pixels and at 200 % zoom, not with larger text alone.
