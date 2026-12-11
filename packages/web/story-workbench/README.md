# @offscreen/story-workbench-web

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

The Storyteller's workspace for a story, for designated developers: a full screen or a panel embedded in the story page. It shows only what the development inspection API returns.

## Entry points

| Entry | Contents |
| --- | --- |
| `@offscreen/story-workbench-web` | `WorkbenchScreen`, `EmbeddedWorkbench` and their props and selection types |
| `@offscreen/story-workbench-web/server` | Server-only `loadCanInspect`: whether the workbench exists for this user; a 404 means no development routes, any other failure throws and is never read as a grant |

## Where to start

- `src/screens/workbench-screen.tsx`: layout, panels and selection.
- `src/live/use-dev-events.ts`: the developer event stream.
- `src/queries.ts`: inspection reads.
- `src/server/capabilities.ts`: the capability check.

## Development

`pnpm --filter @offscreen/story-workbench-web test` runs the specification tests, titled by the `SWB` IDs they prove; expected failures and todos mark `(not built)` statements. The running, failed and held displays and the release absence are also covered by the `apps/web/e2e/workbench` journeys.

## Known gaps

- `loadCanInspect` uses its own `fetch` instead of `@offscreen/web-http/server` and reads the body without a schema (SWB-1).
- Effects re-fetch on another query's `dataUpdatedAt`, and the poll backoff is kept in a ref; `useForgetOnUnmount` repeats what `gcTime: 0` already does.
- One test (preview assembly) calls the internal `nextPreview` directly.
