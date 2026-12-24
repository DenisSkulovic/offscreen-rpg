# FE-08 | Billing and authn follow the web rules, and look alike inside

**Type:** Improvement
**State:** Done
**Blocked:** no
**Parent:** [Frontend standard](../EPIC.md)
**Target branch:** `main`
**Branch:** `change/FE-08-billing-authn`
**Selected by:** owner, 2026-12-24, with the epic

## Outcome

A reader who knows `packages/web/billing` finds everything in `packages/web/authn` where they expect it, and the reverse: the same folders, one place for the address, the reads, the commands and the wording, and pages built from the design system. The five later conversions copy this shape.

## Requirements

- **Kind of change:** requirements change.
- **Requirements built to:** [AW-2 to AW-9, AW-18, AW-25 and AW-27](../../../../packages/web/authn/REQUIREMENTS.md#required-behavior), [BLW-1 to BLW-6](../../../../packages/web/billing/REQUIREMENTS.md#required-behavior), [DS-52](../../../../packages/web/design-system/REQUIREMENTS.md), and the file lists of the three. Unchanged: [membership page](../../../../docs/product/experience/membership.md), [signing in](../../../../docs/product/experience/first-contact.md#signing-in), WEB-15 and WEB-58.
- **Open questions:** none.

## Scope

- **In scope:** both packages; the shared control of a command in the design system; the web rules the conversion showed to be incomplete; in `apps/web` the sign-in and membership pages, which mount them, and the TanStack Query dependency that `HydrationBoundary` needs there.
- **Out of scope:** refusal tables typed by the contract (FE-16); loading states, layouts and `apps/web/app` otherwise (FE-06).
- **Investigated source:** both packages with their tests, the pages that mount them, the design system, `web-http`, the billing and auth routes of the API, and the loaders of the other web packages.
- **Removed or replaced:** the hand-written focus return (`use-account-action.ts`), `billing.types.ts`, `membership-status.ts` as text, the reload button of a failed read, both cards around a page, and every hand-written frame, title, link and alert in the two packages.

### Where the packages departed

| Rule                                                                          | Departure                                                                                               | Now                                                                           |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Same folders, one component or hook per file                                  | Hooks in `src/` and in `components/`; two components and an effect in one file                          | `hooks/`, `components/`, `queries.ts`, `address.ts` in each that needs one    |
| One parser for each route's query; a component does not read the route        | The sign-in button read `window.location`; a repeated `returnTo` broke the page for a signed-in visitor | `readSignInAddress`, `readBillingAddress`                                     |
| The route seeds the cache; server data has one owner                          | The view arrived as a prop and was joined with a command's answer                                       | One query, seeded through `HydrationBoundary`; the confirmation writes to it  |
| Every state of a read; "Try again" reads again                                | No loading and no refresh failure; "Try again" reloaded the document                                    | All six states, with the shared parts                                         |
| A command is a mutation; three outcomes; read again after an unknown one      | Sign-out ran outside the scope; a lost answer read as a failure, and nothing was read again             | Sign-out is a mutation; an unknown answer says so and the membership is read  |
| A pressed control keeps focus                                                 | Native `disabled`, with 60 lines that gave focus back in authn and none in billing                      | `pending`                                                                     |
| Reset a leaving state on `pageshow`                                           | After Back, Subscribe and the sign-in stayed disabled, and a signed-out page could show again           | The page reloads, also when its control was gone                              |
| One status, never several booleans                                            | `pending` beside `failed`; `confirming`, `hidesState` and `message`                                     | One union from each hook                                                      |
| Parts of the design system; one `main` and `h1` in every state                | Copies of all of them; the notices of an ended session had no `h1`, one had no `main`                   | `Page`, `PageHeader`, `TextLink`, `Alert`, `ReadFailure`, `Loading`, `Button` |
| An instant only through the local-time part                                   | Formatted in render, in the server's zone and locale                                                    | `LocalTime`                                                                   |
| A `status` is there before its message; a person's text has its own direction | `aria-live` on the sentence, which changes when the date does; no `dir` on the name                     | Announced only after a return; `dir="auto"`                                   |

### Rules that did not fit

[stack-web](../../../../.agents/rules/stack-web.md) and [web-data](../../../../.agents/rules/web-data.md) now say what this conversion needed: a page without a session has no mutation, where navigation after a command goes, where a context lives, the `testing/` entry, and an example with parts that exist. "Every command carries the owner tag" stays; the sign-out of an old tab does not meet it, and the epic routes that to authn.

## Specification impact

| Specification | Disposition | Evidence or decision                                                                  |
| ------------- | ----------- | ------------------------------------------------------------------------------------- |
| Product       | Unchanged   | The membership and sign-in pages already ask for this; none names the changed wording |
| System        | Unchanged   | The sign-out of an old tab is a gap that existed before, now recorded                 |
| Component     | Changed     | Both requirement sets: the statements above and the file lists                        |
| Related pages | Changed     | The authn-web README: exports and known gaps                                          |

## Plan

For each package: the file moves with green tests, then requirement, failing test, code.

## Verification plan

- **Acceptance criteria:** a press sends one request, also after Back while it runs; after a lost answer the membership is read again and nothing is sent again; a date near midnight hydrates in another zone without an error; a sign-out confirmed after the person moved on still leaves.
- **Checks and verification points:** unit tests, types and lint of both packages and `apps/web`, `pnpm lint:deps`, `pnpm check:structure`, `pnpm docs:check`.
- **Not assigned here:** the end-to-end journeys, which run on `main` after landing.

## Footprint

| Lines         | Expected added | Expected removed | Actual added | Actual removed |
| ------------- | -------------- | ---------------- | ------------ | -------------- |
| Product code  | not estimated  | not estimated    | 791          | 600            |
| Tests         | not estimated  | not estimated    | 1009         | 754            |
| Documentation | not estimated  | not estimated    | 90           | 61             |

Documentation excludes this record and the epic. Moved files count on both sides where Git does not see the move.

## Progress

Built, reviewed and corrected. It lands with the epic's next merge.

## Verification record

| Check                                                                                                                                                                                                                  | Result                                                                                                                                                                                                                                                   |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Red run, authn-web on the unchanged code: AW-2 to AW-9, AW-18, AW-27                                                                                                                                                   | FAIL, 12 cases for the reason each names; four specs because their file did not exist                                                                                                                                                                    |
| Red run, the sign-in page: a repeated `returnTo` (WEB-58)                                                                                                                                                              | FAIL, `path.split is not a function` in place of the redirect home                                                                                                                                                                                       |
| Red run, billing-web, with only `queries.ts` and `address.ts` added: BLW-1 to BLW-6                                                                                                                                    | FAIL, 36 cases; many only because the hook's or the screen's interface changed                                                                                                                                                                           |
| Each new command behavior of billing removed from the finished code, one at a time: the press guard, the read after a failure, the read after Back, no reset while running, the cancelled older read, one confirmation | FAIL, each in its own case; "one confirmation" only after the tests really ran in StrictMode, which the old wrapper did not do                                                                                                                           |
| Unit tests of authn-web, billing-web, `apps/web`, design-system                                                                                                                                                        | PASS (83, 66, 284, 131), on main with FE-06 and FE-16                                                                                                                                                                                                    |
| Types and lint of the four                                                                                                                                                                                             | PASS                                                                                                                                                                                                                                                     |
| `pnpm lint:deps`, `pnpm check:structure`, `pnpm docs:check`                                                                                                                                                            | PASS                                                                                                                                                                                                                                                     |
| Integration tests of the built `apps/web` in Chromium                                                                                                                                                                  | PASS (50), on main with FE-06 and FE-16                                                                                                                                                                                                                  |
| The built pages in Chromium against a stand-in API, with a temporary case: account, sign-in, membership read, managed, returned, unavailable; server HTML in UTC, browser in Tokyo                                     | PASS, no hydration or policy error; this is also the first `Page`, `TextLink` and `LocalTime` in a real Server Component page. The case is not kept                                                                                                      |
| End-to-end journeys (membership, session, usable pages), and a real page restored from the back/forward cache                                                                                                          | NOT RUN: they need the whole application; CI runs the journeys after landing                                                                                                                                                                             |
| A person's pass with keyboard and screen reader                                                                                                                                                                        | NOT RUN                                                                                                                                                                                                                                                  |
| Independent review of the built result                                                                                                                                                                                 | The layout is right to copy. Three High findings: a page restored after sign-out stayed visible, a message about payment was untrue, one control was written twice. All corrected, with the Medium and Low ones; the corrections were not reviewed again |
| Red run of the corrections: DS-42 and DS-52; AW-2 and AW-6; BLW-2, BLW-4 and BLW-5                                                                                                                                     | FAIL: the export list and the missing component; 2 cases; 13 cases, four of them only because the return hook's and the action hook's results were renamed                                                                                               |
| Browser and story tests of the design system, and its stories in the pinned image                                                                                                                                      | PASS (203, 168); six new screenshots looked at, no other changed                                                                                                                                                                                         |
