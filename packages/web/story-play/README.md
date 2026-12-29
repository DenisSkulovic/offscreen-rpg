# @offscreen/story-play-web

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

Browser screens for reading and continuing a story: the current passage and its options, the journal and a single past passage. Routes in `apps/web` mount them.

## Entry points

| Entry                              | Contents                                                                |
| ---------------------------------- | ----------------------------------------------------------------------- |
| `@offscreen/story-play-web`        | `NowScreen`, `JournalScreen`, `PublicationScreen` and their props types |
| `@offscreen/story-play-web/server` | Server-only `loadStoryView`: cache state for the first render                        |

## Where to start

The [folder list](REQUIREMENTS.md#folders) names every folder and its job.

## Component jobs

A component is built when a surface needs it: the reading surface, the passage text, the option group, navigation between the current passage, the journal and stories, the read-only past passage, system feedback (waiting, accepted, blocked, uncertain, failed, recovered: never by color or animation alone), scene media, and ordinary forms. What the participant sees of the look is in [presentation](../../../docs/product/experience/reading-and-choosing.md#presentation); the shared parts are in the [design system](../design-system/README.md).

## Development

`pnpm test:unit --filter=@offscreen/story-play-web` runs the specification tests, one beside each file and titled by the `SPW` IDs they prove; the `(not built)` statements are todos or expected failures in the spec of the file that would show them. The package's exports are tested in `test/public/`.

The Now screen has one persistent live region, a polite `role="status"` for received, pending and settled. Refusals and failed reads are inserted as alerts.

## Known gaps

- The announcements (SPW-34, SPW-79) were not heard with a screen reader.
- Whether the reader is elsewhere on the page (SPW-27) and the return to a journal entry (SPW-30) are tested in happy-dom only, with a stubbed layout and without Next navigation.
- Of SPW-33, `apps/web/e2e/pages/usable.spec.ts` checks the width of 320 pixels, a zoom of 200 % and the keyboard in a browser, with a short passage; long words and reduced motion are not tried.
- An unexpected failure does not show the request's reference: the package reads only the status and the code of a problem, as the other web packages do.
- Some tests assert the private storage key.

What is not built, and the defects, are in the [open questions](REQUIREMENTS.md#open-questions).
