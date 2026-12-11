# @offscreen/stories-web

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

Browser screens for a participant's stories: the stories home, the story list, new-story creation and launch progress. Routes in `apps/web` mount them.

## Entry points

| Entry                           | Contents                                                                                                          |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `@offscreen/stories-web`        | `HomeScreen`, `MyStoriesScreen`, `NewStoryScreen`, `LaunchStatusScreen`, `StoriesSkeleton`                        |
| `@offscreen/stories-web/server` | Server-only first-page loaders: `loadHome`, `loadFirstStoryPage` (and the throwing `fetchHome`, `fetchStoryPage`) |

## Where to start

- `src/screens/new-story-screen.tsx`: story creation from a prompt or a starter release.
- `src/use-launch.ts`, `src/use-launch-status.ts`: the launch command and its status polling.
- `src/queries.ts`, `src/paths.ts`: query keys and the API paths this package reads.
- `src/server/index.ts`: server-side first reads; a failed read returns `undefined` and the screen reads again in the browser.

## Development

`pnpm --filter @offscreen/stories-web test` runs the specification tests, titled by the `STW` IDs they prove; `test/not-built.test.tsx` lists the `(not built)` statements as todos. The inspection opt-in, hold toggle and reference-edition tests carry no ID: no requirement set yet states those development and reference options for this screen.

## Known gaps

- `fetchHome` and `fetchStoryPage` in the server entry have no consumer outside this package's tests.
- The owner-refusal rule and the table of pre-admission refusal codes are copied from authn-web and story-play-web (AW-22).
- The start record stores the full selection, including the Story Prompt, and is never expired.
