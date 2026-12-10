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

## Not owned here

Server code, SQL and the database; archive authorization and document storage (`@offscreen/story-play` and `@offscreen/document-collections` own them, and this package imports only `@offscreen/story-play/schemas`); HTTP transport (`@offscreen/web-http`); other capability web packages. Boundary law: [the web family](../../../.agents/rules/architecture-boundaries.md#the-web-family--browser-side-packages).

```bash
pnpm --filter @offscreen/library-web test
```
