# @offscreen/stories-web

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

Browser screens for a participant's stories: the stories home, the story list, new-story creation and start progress. Routes in `apps/web` mount them.

## Entry points

| Entry                           | Contents                                                                                   |
| ------------------------------- | ------------------------------------------------------------------------------------------ |
| `@offscreen/stories-web`        | `HomeScreen`, `MyStoriesScreen`, `NewStoryScreen`, `LaunchStatusScreen`, `StoriesSkeleton` |
| `@offscreen/stories-web/server` | `loadStories`: the first page of the stories, read on the server for `HydrationBoundary`     |

## Where to start

Every folder and its job: [folders](REQUIREMENTS.md#folders). Start with `src/screens/new-story-screen.tsx` and `src/hooks/use-start.ts`, which send a start.

## Development

`pnpm test:unit --filter=@offscreen/stories-web` runs the specification tests, each beside its file in `src/` and titled by the `STW` IDs it proves; the `(not built)` statements are todos or expected failures in the spec of the file that would show them. The built package's exports are tested in `test/public/`.

## Known gaps

- A long Story Prompt at 320 CSS pixels wide and with enlarged text (STW-83) was not demonstrated in a browser, and the announcements (STW-30) were not heard with a screen reader.
- An unexpected failure does not show the request's reference: the problem schema of `wire.ts` does not read it, as in the other web packages.
- Looking into a collection (STW-50, STW-130) was not demonstrated in a browser.
