# @offscreen/library-web

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

The story archive screen: a story's Library documents as of a chosen publication, with their version history.

## Entry points

| Entry | Contents |
| --- | --- |
| `@offscreen/library-web` | `ArchiveScreen` |
| `@offscreen/library-web/server` | `loadArchive`: the first view read on the server, or the address of the latest publication to redirect to |

## Where to start

- `src/address.ts`: the selection lives only in the address (`publication`, `document`, `version`, `start`); a new selection is a history entry (`pushState`, which Next keeps in step with `useSearchParams`).
- `src/screens/archive-screen.tsx`: reads the address and composes the regions; any read answering 400 or 404 shows "not available".
- `src/queries.ts`: the archive reads as TanStack Query options, shared by the browser and `src/server/index.ts`.
- `src/components/`: one component per region (publications, documents, open document, version history), each with its loading, failure, empty and populated states.

Documents render through [`@offscreen/document-viewer`](../document-viewer/README.md).

## Development

`pnpm --filter @offscreen/library-web test` runs the specification tests, titled by the `LW` IDs they prove; `todo` tests mark statements not built or needing a browser. Without a Next router, `test/next-navigation.ts` stands in for Next's sync of `useSearchParams` with native history calls.

## Known gaps

- LW-5: the document read does not return the version's media type, so the screen takes it from the document pages already read; a version outside them renders as plain text. Story Play's archive document response (`archiveDocumentSchema`) would need `mediaType`.
- LW-6: spoiler classification is not in any archive read, and Story Play places spoiler disclosure outside its current scope.
- LW-17: keyboard operation at a 320 CSS pixel viewport needs a browser suite; the heading outline, current markers and polite loading are tested.
