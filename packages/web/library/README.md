# @offscreen/library-web

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

The story archive screen: a story's Library documents as of a chosen passage, with their version history.

## Entry points

| Entry                           | Contents                                                                                                                                  |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `@offscreen/library-web`        | `ArchiveScreen`                                                                                                                           |
| `@offscreen/library-web/server` | `loadArchive`: the first view read on the server, for the page's `HydrationBoundary`, or the address of the latest passage to redirect to |

## Where to start

Every folder and its job: [Folders](REQUIREMENTS.md#folders).

Documents render through [`@offscreen/document-viewer`](../document-viewer/README.md).

## Development

`pnpm test:unit --filter=@offscreen/library-web` runs the specification tests, titled by the `LW` IDs they prove; `todo` tests mark statements not built. Without a Next router, `test/next-navigation.ts` stands in for Next's sync of `useSearchParams` with native history calls.

## Known gaps

What is not built or not decided is under [Open questions](REQUIREMENTS.md#open-questions).
LW-17 is shown in a browser by the page checks of Web (`apps/web/e2e/pages/usable.spec.ts`), which open the archive with a document at 320 CSS pixels and at 200 % zoom.
