# AW-CONF-01 | The sign-in screens and the owner scope meet their requirement set

**Type:** Improvement (maintenance against the baseline)
**State:** Done, 2026-12-11. Squash-merged to `main`.
**Parent:** [Component requirements](../../../../open/component-requirements/EPIC.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-11 (in conversation): align the web packages' code to their sets, web-http and authn-web first.

## Requirements

Judged against the unchanged [authn-web set](../../../../../packages/web/authn/REQUIREMENTS.md), AW-1 to AW-26.

## Result

| Statement | Change                                                                                                                                                                |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AW-4      | A failed provider sign-in returns to `/sign-in?error=signin&returnTo=…`, keeping the destination.                                                                     |
| AW-5      | An own-origin path check in every decoding (one leading `/`, no `//` or `/\`, no dot segment, no control character; query kept) replaces the hand-written route list. |
| AW-9      | The account screen links back to the participant's stories.                                                                                                           |
| AW-18     | The scope's notice takes focus when shown.                                                                                                                            |
| AW-22     | `isOwnerRefusal` is exported; stories-web and story-play-web import it (new dependency on authn-web) and their copies are removed.                                    |
| AW-26     | When a command is running as the scope ends, the notice says the last change may or may not have taken effect.                                                        |

**Not built here:**

- AW-10 to AW-13, the settings screen, need the display-settings slice that is not built in any owner: Authn storage (AN-54 to AN-57, a migration), the API route (API-68) and first-paint rendering (WEB-50). That is one issue across four units.
- AW-25 waits on a 44 px design-system button size; removing the local height would break AW-14.

**Removed:** the duplicated pending and focus-return logic of the two buttons, now `useAccountAction` with `useFocusReturn`; the route allowlist; two copies of the owner-refusal rule; four lint suppressions on the buttons and the scope's nested ternary.

## Verification

authn-web 52 PASS, 1 expected failure (AW-10), 4 todo; stories-web 42 PASS; story-play-web 53 PASS; admin-web 58 PASS; Web unit suite 115 PASS, 12 todo; consumers typecheck clean; `check:structure` PASS. Journeys NOT RUN: a real GitHub sign-in round trip with a return destination was not exercised.
