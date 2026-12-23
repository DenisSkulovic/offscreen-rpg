# @offscreen/library-web

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

The story archive screen: a story's Library documents as of a chosen passage, with their version history.

## Entry points

| Entry                           | Contents                                                                                              |
| ------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `@offscreen/library-web`        | `ArchiveScreen`                                                                                       |
| `@offscreen/library-web/server` | `loadArchive`: the first view read on the server, or the address of the latest passage to redirect to |

## Where to start

Every file and its job: [Files](REQUIREMENTS.md#files).

Documents render through [`@offscreen/document-viewer`](../document-viewer/README.md).

## Development

`pnpm test:unit --filter=@offscreen/library-web` runs the specification tests, titled by the `LW` IDs they prove; `todo` tests mark statements not built or needing a browser. Without a Next router, `test/next-navigation.ts` stands in for Next's sync of `useSearchParams` with native history calls.

## Known gaps

- LW-14: an empty `document` or `version` in the address counts as absent, so `?passage=2&document=` shows the passage instead of "not available", and the ids are not checked for shape before a read is sent.
- LW-5: the document read does not return the version's media type, so the screen takes it from the document pages already read; a version outside them renders as plain text. Story Play's archive document response (`archiveDocumentSchema`) would need `mediaType`.
- LW-6: spoiler classification is not in any archive read, and Story Play places spoiler disclosure outside its current scope.
- LW-17: keyboard operation at a 320 CSS pixel viewport needs a browser suite; the heading outline, current markers and polite loading are tested.
