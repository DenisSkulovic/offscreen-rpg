# @offscreen/story-play-web

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

Browser screens for reading and continuing a story: the current passage and its options, the journal and a single past passage. Routes in `apps/web` mount them.

## Entry points

| Entry                              | Contents                                                                |
| ---------------------------------- | ----------------------------------------------------------------------- |
| `@offscreen/story-play-web`        | `NowScreen`, `JournalScreen`, `PublicationScreen` and their props types |
| `@offscreen/story-play-web/server` | Server-only `loadStoryView` for the first render                        |

## Where to start

- `src/screens/now-screen.tsx`: the current passage, its options and the controls; `src/story-text.ts` holds its wording and what the live regions say.
- `src/use-command.ts`: sending a command with its frozen operation id, the tab's record of it (keyed by the session's owner tag) and unknown outcomes.
- `src/components/paid-button.tsx`: the one consent control: it shows the maximum and the click is the consent (choices, opening, retry).
- `src/live/use-story-events.ts`, `src/live/use-progress-fallback.ts`: the content-free event stream and its fallback rereads.
- `src/queries.ts`: query keys and reads.

## Development

`pnpm test:unit --filter=@offscreen/story-play-web` runs the specification tests, titled by the `SPW` IDs they prove; `test/not-built.test.tsx` lists the `(not built)` statements as todos until their provider fields or states exist.

The Now screen has two persistent live regions: a polite `role="status"` for received, pending and settled, and a `role="alert"` region holding the visible refusals, failures and refresh errors. They have not been checked with a screen reader. Whether the reader is elsewhere on the page (SPW-27) and the return to a journal entry (SPW-30) are tested in happy-dom only, with a stubbed layout and without Next navigation.

## Known gaps

- Not built until the provider has them (see the markers): passage titles (SPW-1), reading on and endings (SPW-3, SPW-41), an uncertain charge (SPW-19), the named refusals of SPW-21, why an opening is blocked (SPW-32) and publication-time presentation (SPW-39). SPW-18 waits for its threshold.
- A choice or retry whose request never reached the server is never resolved by the story view (SPW-12), so that tab's paid controls stay blocked until the tab is closed. Unlike a start (STW-16, STW-25), the participant cannot explicitly send the same command again under its identity, although its replay would be safe ([SP-22](../../domain/story-play/REQUIREMENTS.md#continuing-a-story)). Changing this is a requirements change to this set, recorded separately by the owner on 2026-12-20.
- Option buttons wrap long labels with local classes because the design system has no wrapping button variant (SPW-38).
- The table of pre-admission refusal codes is copied here and in stories-web. Owner refusal is `isOwnerRefusal` from `@offscreen/web-http` (AW-22, WH-23).
- `use-command.ts` and `queries.ts` each mix several concerns and are over the structure limits.
- Some tests assert the private storage key and the refusal marker in the cache.
