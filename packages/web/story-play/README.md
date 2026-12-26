# @offscreen/story-play-web

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

Browser screens for reading and continuing a story: the current passage and its options, the journal and a single past passage. Routes in `apps/web` mount them.

## Entry points

| Entry                              | Contents                                                                |
| ---------------------------------- | ----------------------------------------------------------------------- |
| `@offscreen/story-play-web`        | `NowScreen`, `JournalScreen`, `PublicationScreen` and their props types |
| `@offscreen/story-play-web/server` | Server-only `loadStoryView`: cache state for the first render                        |

## Where to start

The [file list](REQUIREMENTS.md#files) names every file and its job.

## Component jobs

A component is built when a surface needs it: the reading surface, the passage text, the option group, navigation between the current passage, the journal and stories, the read-only past passage, system feedback (waiting, accepted, blocked, uncertain, failed, recovered: never by color or animation alone), scene media, and ordinary forms. What the participant sees of the look is in [presentation](../../../docs/product/experience/reading-and-choosing.md#presentation); the shared parts are in the [design system](../design-system/README.md).

## Development

`pnpm test:unit --filter=@offscreen/story-play-web` runs the specification tests, one beside each file and titled by the `SPW` IDs they prove; a `(not built)` statement waits as a todo in the spec of the file that would show it.

The Now screen has one persistent live region, a polite `role="status"` for received, pending and settled. Refusals, failures and refresh errors are inserted as alerts. They have not been checked with a screen reader. Whether the reader is elsewhere on the page (SPW-27) and the return to a journal entry (SPW-30) are tested in happy-dom only, with a stubbed layout and without Next navigation.

## Known gaps

- Not built until the provider has them (see the markers): passage titles (SPW-1), reading on and endings (SPW-3, SPW-41), the named refusals of SPW-21, why an opening is blocked (SPW-32) and publication-time presentation (SPW-39). SPW-18 waits for its threshold.
- A choice or retry whose request never reached the server is never resolved by the story view (SPW-12), so that tab's paid controls stay blocked until the tab is closed. Unlike a start (STW-16, STW-25), the participant cannot explicitly send the same command again under its identity, although its replay would be safe ([SP-22](../../domain/story-play/REQUIREMENTS.md#continuing-a-story)). Changing this is a requirements change to this set, recorded separately by the owner on 2026-12-20.
- The API does not name a story's language, so a passage has a direction but no `lang`: a screen reader may pronounce it in the wrong language ([owner decision](../../../work/open/frontend-standard/EPIC.md#owner-decisions)).
- Some tests assert the private storage key.
