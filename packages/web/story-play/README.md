# @offscreen/story-play-web

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

Browser screens for reading and continuing a story: the current passage and its options, the journal and a single past passage. Routes in `apps/web` mount them.

## Entry points

| Entry                              | Contents                                                                |
| ---------------------------------- | ----------------------------------------------------------------------- |
| `@offscreen/story-play-web`        | `NowScreen`, `JournalScreen`, `PublicationScreen` and their props types |
| `@offscreen/story-play-web/server` | Server-only `loadStoryView` for the first render                        |

## Where to start

- `src/screens/now-screen.tsx`: the current passage, its offered intentions and the decision.
- `src/use-command.ts`: sending a command with its frozen operation id and showing unknown outcomes.
- `src/live/use-story-events.ts`, `src/live/use-progress-fallback.ts`: the content-free event stream and its fallback rereads.
- `src/queries.ts`: query keys and reads.

## Development

`pnpm --filter @offscreen/story-play-web test` runs the specification tests, titled by the `SPW` IDs they prove; `test/not-built.test.tsx` lists the `(not built)` statements as todos until their provider fields or states exist.

## Known gaps

- The owner-refusal rule and the table of pre-admission refusal codes are copied here and in stories-web instead of having one owner (AW-22).
- `use-command.ts` and `queries.ts` each mix several concerns; the paid button and money formatting live in the choice list but serve three panels.
- Some tests assert the private storage key and the refusal marker in the cache.
