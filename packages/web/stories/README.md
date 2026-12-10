# @offscreen/stories-web

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

Browser screens for a participant's stories: the stories home, the story list, new-story creation and launch progress. Routes in `apps/web` mount them.

## Entry points

| Entry | Contents |
| --- | --- |
| `@offscreen/stories-web` | `HomeScreen`, `MyStoriesScreen`, `NewStoryScreen`, `LaunchStatusScreen`, `StoriesSkeleton` |
| `@offscreen/stories-web/server` | Server-only first-page loaders: `loadHome`, `loadFirstStoryPage` (and the throwing `fetchHome`, `fetchStoryPage`) |

## Where to start

- `src/screens/new-story-screen.tsx`: story creation from a prompt or a starter release.
- `src/use-launch.ts`, `src/use-launch-status.ts`: the launch command and its status polling.
- `src/queries.ts`, `src/paths.ts`: query keys and the API paths this package reads.
- `src/server/index.ts`: server-side first reads; a failed read returns `undefined` and the screen reads again in the browser.

## Not owned here

Server code, SQL and the database; story and launch rules (`@offscreen/stories` and `@offscreen/story-play` own them, and this package imports only their browser-safe `./schemas` entries, plus `@offscreen/document-collections/schemas`); HTTP transport (`@offscreen/web-http`); other capability web packages. Boundary law: [the web family](../../../.agents/rules/architecture-boundaries.md#the-web-family--browser-side-packages).

```bash
pnpm --filter @offscreen/stories-web test
```
