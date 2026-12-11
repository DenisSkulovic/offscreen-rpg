# STW-CONF-01 | The stories screens meet their requirement set

**Type:** Improvement (maintenance against the baseline)
**State:** Done, 2026-12-11. Squash-merged to `main`.
**Parent:** [Component requirements](../../../../open/component-requirements/EPIC.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-11 (in conversation): align the web packages' code to their sets.

## Requirements

Judged against the unchanged [stories-web set](../../../../../packages/web/stories/REQUIREMENTS.md), STW-1 to STW-38, approved by the owner on 2026-12-11.

## Result

| Statement            | Change                                                                                                                                                                                                                                                                                                                                                               |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| STW-34               | One form; Begin (or Play) is enabled only while a fresh quote of exactly the current selection is shown beside it, and sends the start with that quote's token and pinned selection. The quote is read once the selection settles and read again before it goes stale; an edit or a stale quote hides the amount and disables Begin. The Show the cost step is gone. |
| STW-15               | Amounts are formatted from the micro-USD digits, never through floating point.                                                                                                                                                                                                                                                                                       |
| STW-19               | The tab record holds only the launch identity, the quote token and the participant's own selection, keyed by the session incarnation (`ownerTag`), and is parsed with a strict schema.                                                                                                                                                                               |
| STW-11               | The Story Prompt and reference bounds are read from `STORY_LIMITS` in Stories.                                                                                                                                                                                                                                                                                       |
| STW-12               | No Storyteller profile is required; without a choice the server's default applies.                                                                                                                                                                                                                                                                                   |
| STW-9                | My stories lists stories without a first passage apart from playable ones.                                                                                                                                                                                                                                                                                           |
| STW-29               | Beginning a story is a labelled native form submitted by its button.                                                                                                                                                                                                                                                                                                 |
| STW-30               | The status screen has one persistent polite region; checking is announced, an acknowledged start is not announced as started.                                                                                                                                                                                                                                        |
| STW-5, STW-7, STW-26 | "Try again" and "Check status" join a read in flight.                                                                                                                                                                                                                                                                                                                |

**Removed:** the Show the cost button and its separate quote mutation; the quote panel's content (`src/components/quote-panel.tsx` is left empty; its deletion awaits the owner); the user-id record key and its unread fields (`initiatingUserId`, `createdAt`, `localDraftRef`, `consent`); the `userId` props of `HomeScreen`, `NewStoryScreen` and `LaunchStatusScreen`.

**Outside the package:** `apps/web` home, new-story and launch pages and `src/story-host/ordinary.tsx` no longer pass `userId`; the e2e fixtures and specs no longer click Show the cost.

**Marker changes:** removed from STW-9, STW-11, STW-12, STW-15, STW-19 and STW-34. STW-29 now `(unverified: the 320 CSS pixel and enlarged-text layout is not checked in a browser)`; STW-30 now `(unverified: not checked with a screen reader)`. Reasons corrected on STW-10, STW-13, STW-14, STW-31, STW-35, STW-36, STW-37 and STW-38 to name the missing provider data or the design-system gap.

**Not built:** STW-10, STW-38 (Story Play's story summary has no premise, situation, waiting, last participation or ended state); STW-13 (the experience catalogue has only title and summary); STW-14 (no published refusal code for the day's steps with a continue time); STW-35, STW-36 (Stories has no draft store or route); STW-37 (no Story Prompt field exists before sign-in; every stories page is behind sign-in); STW-31 (the design system exports no link form of its button).

## Review

An independent review of the first candidate found:

- **High:** the shown quote went stale 30 s before expiry with nothing reading it again, and Begin re-quoted on click, so a start could carry a maximum that was never shown. Corrected: Begin sends only the shown quote, is enabled only while it is fresh for the current selection, and the quote is read again before it goes stale.
- **Medium:** no test proved that an edit withdraws the shown maximum and that Begin then sends the new quote. Added.
- **Medium:** the STW-37 marker gave the wrong reason. Corrected.
- **Low:** `statusLabel` lost its exhaustive `Record`; the 4xx refusal rule was written twice; a session ending after the quote was reported as unknown rather than not sent; `quoteText` lived in the quote panel. All corrected.
- **Structure:** the first candidate made existing size and complexity violations worse. Each is now at or below its `origin/main` value.

## Verification

stories-web vitest 58 PASS, 7 todo; typecheck clean; package eslint clean; apps/web typecheck clean and story-host tests 2 PASS; `check:structure` PASS with no violation worse than on `origin/main`. The fail-first run against `origin/main`'s package source is quoted in the commit evidence. e2e and the start journey NOT RUN.
