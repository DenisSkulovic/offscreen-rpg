# @offscreen/story-workbench-web

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

The Storyteller's workspace for a story, for designated developers: a full screen or a panel embedded in the story page. It shows only what the development inspection API returns.

## Entry points

| Entry | Contents |
| --- | --- |
| `@offscreen/story-workbench-web` | `WorkbenchScreen`, `EmbeddedWorkbench` and their props; the selection lives in the `attempt` and `tab` search parameters |
| `@offscreen/story-workbench-web/server` | Server-only `loadCanInspect`: whether the workbench exists for this user; a 404 means no development routes, any other failure throws and is never read as a grant |

## Where to start

- `src/screens/workbench-screen.tsx`: panels, the address-owned selection and concealment.
- `src/live/use-dev-events.ts`: the developer event stream.
- `src/queries.ts`: inspection reads.
- `src/server/capabilities.ts`: the capability check.

## Development

`pnpm test:unit --filter=@offscreen/story-workbench-web` runs the specification tests, titled by the `SWB` IDs they prove. `test/next-navigation.ts` stands in for Next's `useSearchParams`, which follows native `history.pushState`; the selected attempt and tab are written with `pushState`, so SWB-21 is proven only against that stand-in. The running, failed and held displays and the release absence are also covered by the `apps/web/e2e/workbench` journeys.

## Known gaps

- SWB-19 is not built for the embedded layout: the documents panel precedes the player's `h1` in DOM order (expected-failure test).
- Loading is announced through one persistent polite status region beside the panel toggles; no screen reader was run against it.
- SWB-21 is unverified in a real browser: no journey picks an attempt or tab and goes back.
- The poll backoff is kept in a ref, and the row and expense reads are re-read by effects keyed on the manifest's `dataUpdatedAt`.
- `InspectionSession`, `useDevEvents`, `WorkbenchShell`, `DocumentPanel`, `UsageView` and `WorkbenchLayout` are over the function size or complexity budget (suppressed debt).
