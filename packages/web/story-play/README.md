# @offscreen/story-play-web

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

Browser screens for reading and continuing a story: the current passage and its options, the journal and a single past passage. Routes in `apps/web` mount them.

## Entry points

| Entry | Contents |
| --- | --- |
| `@offscreen/story-play-web` | `NowScreen`, `JournalScreen`, `PublicationScreen` and their props types |
| `@offscreen/story-play-web/server` | Server-only `loadStoryView` for the first render |

## Where to start

- `src/screens/now-screen.tsx`: the current passage, its offered intentions and the decision.
- `src/use-command.ts`: sending a command with its frozen operation id and showing unknown outcomes.
- `src/live/use-story-events.ts`, `src/live/use-progress-fallback.ts`: the content-free event stream and its fallback rereads.
- `src/queries.ts`: query keys and reads.

## Not owned here

Server code, SQL and the database; admission, publication and story rules (`@offscreen/story-play` owns them, and this package imports only its browser-safe `./schemas` entry); HTTP transport (`@offscreen/web-http`); other capability web packages. Boundary law: [the web family](../../../.agents/rules/architecture-boundaries.md#the-web-family--browser-side-packages).

```bash
pnpm --filter @offscreen/story-play-web test
```
