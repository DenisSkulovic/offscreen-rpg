# @offscreen/story-workbench-web

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

The Storyteller's workspace for a story, for designated developers: a full screen or a panel embedded in the story page. It shows only what the development inspection API returns.

## Entry points

| Entry | Contents |
| --- | --- |
| `@offscreen/story-workbench-web` | `WorkbenchScreen` and `EmbeddedWorkbench`; the picked attempt lives in the `attempt` search parameter |
| `@offscreen/story-workbench-web/server` | Server-only `loadCanInspect`: whether the workbench exists for this user; a 404 means no development routes, any other failure throws and is never read as a grant |

## Where to start

The folders and the job of each are listed in [REQUIREMENTS.md](REQUIREMENTS.md#folders).

## Development

`pnpm test:unit --filter=@offscreen/story-workbench-web` runs the specification tests, titled by the `SWB` IDs they prove. `test/next-navigation.ts` stands in for Next's `useSearchParams`, which follows native `history.pushState`; the picked attempt is written with `pushState`, so SWB-21 is proven only against that stand-in. No end-to-end journey opens the workbench.

## Known gaps

- SWB-41 is not built: in the embedded layout the documents panel precedes the player's `h1` in DOM order (expected-failure test).
- SWB-35 is not built: a running attempt shows what is booked so far as if it were its cost (expected-failure test).
- The live preview was not watched in the running application (SWB-10): the end-to-end stack runs the release build, which has no workbench.
- What SWB-29, SWB-33 and SWB-34 name about an attempt, such as its token counts, times and story context, is not shown; the inspection API does not disclose them.
- Loading is a status that appears together with its label, so a screen reader may not announce it (SWB-16); none was run.
- SWB-21 is unverified in a real browser: no journey picks an attempt and goes back.
