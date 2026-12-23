# @offscreen/stories-web

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

Browser screens for a participant's stories: the stories home, the story list, new-story creation and start progress. Routes in `apps/web` mount them.

## Entry points

| Entry                           | Contents                                                                                   |
| ------------------------------- | ------------------------------------------------------------------------------------------ |
| `@offscreen/stories-web`        | `HomeScreen`, `MyStoriesScreen`, `NewStoryScreen`, `LaunchStatusScreen`, `StoriesSkeleton` |
| `@offscreen/stories-web/server` | Server-only first-page loaders: `loadFirstStoryPage` (and the throwing `fetchStoryPage`)   |

## Where to start

Every file and its job: [files](REQUIREMENTS.md#files). Start with `src/screens/new-story-screen.tsx` and `src/use-start.ts`, which send a start.

## Development

`pnpm test:unit --filter=@offscreen/stories-web` runs the specification tests, each beside its file in `src/` and titled by the `STW` IDs it proves; the `(not built)` statements are todos in the spec of the file that would show them. The built package's exports are tested in `test/public/`.

## Known gaps

- `fetchStoryPage` in the server entry has no consumer outside this package's tests.
- The table of pre-admission refusal codes is copied from story-play-web. Owner refusal is `isOwnerRefusal` from `@offscreen/web-http` (AW-22, WH-23).
- Buttons that are links use a local style (`PRIMARY_LINK`): the design system exports no link form of its button (STW-31).
- The My stories route has no `loading.tsx`: one at `stories/` would also cover the new-story, launch and story routes below it.
