# @offscreen/library-web

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

The story archive screen: a story's Library documents as of a chosen passage, with their version history.

## Entry points

| Entry                           | Contents                                                                                                                                  |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `@offscreen/library-web`        | `ArchiveScreen`                                                                                                                           |
| `@offscreen/library-web/server` | `loadArchive`: the first view read on the server, for the page's `HydrationBoundary`, or the address of the latest passage to redirect to |

## Where to start

Every file and its job: [Files](REQUIREMENTS.md#files).

Documents render through [`@offscreen/document-viewer`](../document-viewer/README.md).

## Development

`pnpm test:unit --filter=@offscreen/library-web` runs the specification tests, titled by the `LW` IDs they prove; `todo` tests mark statements not built or needing a browser. Without a Next router, `test/next-navigation.ts` stands in for Next's sync of `useSearchParams` with native history calls.

## Known gaps

- LW-5: the document read does not return the version's media type, so a path ending in `.md` renders as Markdown and anything else as plain text. Story Play's archive document response (`archiveDocumentSchema`) would need `mediaType`.
- LW-6: spoiler classification is not in any archive read, and Story Play places spoiler disclosure outside its current scope.
- LW-17: the document's own text does not follow its direction yet, because the [document viewer](../document-viewer/README.md) sets none; keyboard operation at a 320 CSS pixel viewport needs a browser suite; the heading outline and the current markers are tested.
