# @offscreen/stories-web

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

Browser screens for a participant's stories: the stories home, the story list, new-story creation and start progress. Routes in `apps/web` mount them.

## Entry points

| Entry                           | Contents                                                                                   |
| ------------------------------- | ------------------------------------------------------------------------------------------ |
| `@offscreen/stories-web`        | `HomeScreen`, `MyStoriesScreen`, `NewStoryScreen`, `LaunchStatusScreen`, `StoriesSkeleton` |
| `@offscreen/stories-web/server` | Server-only first-page loaders: `loadFirstStoryPage` (and the throwing `fetchStoryPage`)   |

## Where to start

- `src/screens/new-story-screen.tsx`: story creation from a prompt, as one form whose Begin sends the start with the maximum the server reported beside it (the first start learns it from a `maximum_changed` refusal).
- `src/use-start.ts`: the start sent once under a client key, its tab record keyed by the session incarnation, and the read by client key after a lost answer.
- `src/components/start-form-parts.tsx`: the start control, the problems region and the unresolved start.
- `src/components/picker-dialog.tsx`: the window every New Story picker opens, with the list beside the viewed item's details; `story-preset-picker.tsx`, `storyteller-picker.tsx` and `reference-picker.tsx` use it.
- `src/queries.ts`, `src/paths.ts`: query keys and the API paths this package reads.
- `src/server/index.ts`: server-side first reads; a failed read returns `undefined` and the screen reads again in the browser.

## Development

`pnpm test:unit --filter=@offscreen/stories-web` runs the specification tests, titled by the `STW` IDs they prove; `test/not-built.test.tsx` lists the `(not built)` statements as todos. The inspection opt-in, hold toggle and reference-edition tests carry no ID: no requirement set yet states those development and reference options for this screen.

## Known gaps

- `fetchStoryPage` in the server entry has no consumer outside this package's tests.
- The table of pre-admission refusal codes is copied from story-play-web. Owner refusal is `isOwnerRefusal` from `@offscreen/web-http` (AW-22, WH-23).
- Buttons that are links use a local style (`PRIMARY_LINK`): the design system exports no link form of its button (STW-31).
- The My stories route has no `loading.tsx`: one at `stories/` would also cover the new-story, launch and story routes below it.
