# SPW-CONF-01 | The Story Play screens meet their requirement set

**Type:** Improvement (maintenance against the baseline)
**State:** Done, 2026-12-11. Squash-merged to `main`.
**Parent:** [Component requirements](../../../../open/component-requirements/EPIC.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-11 (in conversation): align the web packages' code to their sets.

## Requirements

Judged against the unchanged [story-play-web set](../../../../../packages/web/story-play/REQUIREMENTS.md), SPW-1 to SPW-41, including the owner's decisions written into it: no separate cost-confirmation step, a passage may offer no options, and a passage may end the story.

## Result

| Statement      | Change                                                                                                                                                                                              |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SPW-11         | The tab's record holds only the operation id, story, quote token and the request (kind and tuple) the quote was bound to, keyed by the session's owner tag; the user id and creation time are gone. |
| SPW-14         | The unknown-outcome notice no longer states a ten-minute quote lifetime.                                                                                                                            |
| SPW-15, SPW-34 | Two persistent live regions: a polite status for received, pending and settled, and one alert region holding the visible refusals, failures, outage and refresh errors.                             |
| SPW-22         | Offline is shown from TanStack Query's online state, apart from a lost progress stream.                                                                                                             |
| SPW-26         | Fallback reads continue while the story is held, backing off 2, 5, 10 and 30 s while the held view is unchanged.                                                                                    |
| SPW-27         | A new passage replaces the old one in place; **Read new passage** appears only when the passage heading is out of view, in a sticky wrapper, and never takes focus by itself.                       |
| SPW-30         | Journal entries carry `entry-<sequence>` ids and a past passage links back to its entry; the loaded journal pages stay in the cache. The journey link reads "Back to the current passage".          |
| SPW-32         | One consent control beside its maximum; the separate review step (`OpeningCostReview`) is gone.                                                                                                     |
| SPW-24, SPW-35 | "Try again" joins a read under way (`cancelRefetch: false`); the story route has a `loading.tsx` for its server first view.                                                                         |

**Also:** on mount the screen removes this tab's command records written under another owner tag.

**Removed:** `opening-cost-review.tsx` and its review step; the `userId` prop of `NowScreen` and `useCommand` (and its pass-through in `apps/web`); unread record fields. `PaidButton` moved to its own file; the Now screen is split into `story-text.ts`, `use-new-passage.ts`, `story-alerts.tsx` and `story-progress.tsx`; journal and past passage share `PastPassage`.

**Outside the package:** `apps/web/app/(authenticated)/stories/[storyId]/page.tsx` (no `userId`), new `loading.tsx` there, `apps/web/src/story-host/story-host.test.tsx` (props), `eslint-suppressions.json` (stale entries pruned by the structure gate); `packages/domain/story-play/REQUIREMENTS.md` (a not-built statement that the story read says why an opening is blocked; reading on, the ending, titles and presentation already had not-built statements).

## Requirement clarified

SPW-11 now says the record holds "the command's identity, kind, story, and its quote reference with the request that quote was bound to". This is a clarification, authorized by the coordinator, not a behavior change: SPW-12 needs the request to tell whether the story has moved past the passage the command was made from.

## Markers

- Removed (met): SPW-11, SPW-14, SPW-22, SPW-26, SPW-27, SPW-30, SPW-34.
- Added `unverified`: SPW-27 (stubbed layout), SPW-30 (no Next navigation), SPW-34 (no screen reader).
- Reasons corrected or added: SPW-3, SPW-18, SPW-19, SPW-21, SPW-38, SPW-41.
- Added `not built`: SPW-32 (the story read does not say why the opening is blocked).

## Not built

Provider or API needs: SPW-1 (publication title), SPW-3 and SPW-41 (publications always carry one to four options; no read-on command or ending), SPW-19 (story read does not flag an uncertain charge), SPW-21 (the API does not return the named refusals), SPW-32 (why the opening is blocked), SPW-39 (publication-time presentation). SPW-18 waits for the responsiveness threshold. SPW-38 needs a wrapping button variant in the design system.

## Review

One independent review of the built result found no Critical or High findings. Its Medium and Low findings, all corrected:

- The SPW-11 test planted a key nothing reads. It now plants a valid record under another real-format owner tag (this screen sends and the record is removed), and the same record under this owner tag (every paid control is blocked). All three SPW-11 tests fail against `main`'s `use-command.ts`.
- SPW-11's wording did not cover the kept request: clarified (above).
- SPW-26: unchanged held reads stayed at 2 s indefinitely. They now back off to 30 s and start again on any change; the test asserts the steps and failed first.
- Records of other session incarnations in this tab are removed on mount.
- The Story Play provider needs are recorded in its set.

## Verification

See the commit's `Evidence:` line. Journey NOT RUN.
