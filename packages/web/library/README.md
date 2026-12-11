# @offscreen/library-web

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

The story archive screen: a story's Library documents as of a chosen publication, with their version history.

## Entry points

| Entry | Contents |
| --- | --- |
| `@offscreen/library-web` | `ArchiveScreen` and its props and selection types |

## Where to start

- `src/screens/archive-screen.tsx`: publication choice, document tree and the open document.
- `src/components/document-tree.tsx`, `src/components/publication-select.tsx`, `src/components/version-history.tsx`.
- `src/queries.ts`: archive reads.

Documents render through [`@offscreen/document-viewer`](../document-viewer/README.md).

## Development

`pnpm --filter @offscreen/library-web test` runs the specification tests, titled by the `LW` IDs they prove; expected failures mark `(not built)` statements.

## Known gaps

- The product page marks the story archive itself `(not built)`; this screen is a partial realization without spoiler classification (LW-6), which Story Play currently places outside its scope.
- The selection is kept in component state and mirrored into the address with `history.replaceState`, so it has two owners.
- Reads use `staleTime: Infinity` and no retry, against the stack's default of 30 s and one transient retry; no requirement asks for the difference.
