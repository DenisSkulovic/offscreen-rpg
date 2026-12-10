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

## Not owned here

Server code, SQL and the database; inspection authority, audit and what may be disclosed (`@offscreen/story-play` and the API own them, and this package imports only the browser-safe `@offscreen/story-play/schemas`); HTTP transport (`@offscreen/web-http`); other capability web packages. Boundary law: [the web family](../../../.agents/rules/architecture-boundaries.md#the-web-family--browser-side-packages).

```bash
pnpm --filter @offscreen/story-workbench-web test
```
