# @offscreen/stories-web

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

Browser screens for a participant's stories: the stories home, the story list, new-story creation and launch progress. Routes in `apps/web` mount them.

## Entry points

| Entry                           | Contents                                                                                                          |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `@offscreen/stories-web`        | `HomeScreen`, `MyStoriesScreen`, `NewStoryScreen`, `LaunchStatusScreen`, `StoriesSkeleton`                        |
| `@offscreen/stories-web/server` | Server-only first-page loaders: `loadHome`, `loadFirstStoryPage` (and the throwing `fetchHome`, `fetchStoryPage`) |

## Where to start

- `src/screens/new-story-screen.tsx`: story creation from a prompt or a starter release, as one form whose Begin or Play quotes and starts in one action, with the maximum shown beside it.
- `src/use-start-quote.ts`: the quote of the settled selection, shown with the control while it is fresh and read again before it goes stale.
- `src/use-launch.ts`, `src/use-launch-status.ts`: the start sent once with the shown quote, its tab record keyed by the session incarnation, and its status polling.
- `src/components/start-form-parts.tsx`: the start control with its maximum, the problems region and the Storyteller field.
- `src/components/money.ts`: exact micro-USD amounts and the maximum shown with the control.
- `src/queries.ts`, `src/paths.ts`: query keys and the API paths this package reads.
- `src/server/index.ts`: server-side first reads; a failed read returns `undefined` and the screen reads again in the browser.

## Development

`pnpm --filter @offscreen/stories-web test` runs the specification tests, titled by the `STW` IDs they prove; `test/not-built.test.tsx` lists the `(not built)` statements as todos. The inspection opt-in, hold toggle and reference-edition tests carry no ID: no requirement set yet states those development and reference options for this screen.

## Known gaps

- `src/components/quote-panel.tsx` is empty; its deletion awaits the owner.

- `fetchHome` and `fetchStoryPage` in the server entry have no consumer outside this package's tests.
- The table of pre-admission refusal codes is copied from story-play-web. Owner refusal is `isOwnerRefusal` from `@offscreen/web-http` (AW-22, WH-23).
- Buttons that are links use a local style (`PRIMARY_LINK`): the design system exports no link form of its button (STW-31).
- The My stories route has no `loading.tsx`: one at `stories/` would also cover the new-story, launch and story routes below it.
