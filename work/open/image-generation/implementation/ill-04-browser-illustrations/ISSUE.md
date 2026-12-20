# ILL-04 | A participant sees, asks for and waits for the illustration of a passage in the browser

**Type:** Feature
**State:** In verification
**Parent:** [ILL-E1](../EPIC.md)
**Target branch:** `implementation/image-generation`
**Branch:** `change/ill-04-browser-illustrations`
**Selected by:** owner, 2026-12-20 ("continue toward the working vertical slice wherever dependencies permit")

## Outcome

The story screen shows a passage's illustration below its text, quiet pending and unavailable states, and a control that asks for one with its maximum cost shown first. Nothing about illustrations blocks reading or choosing.

## Requirements

- **Kind of change:** requirements change, baselined 2026-12-20 ([ILL-D01](../../PROPOSAL.md)); the web statements SPW-45 to SPW-48 are written with this issue.
- **Requirements built to:** [reading and choosing: illustrations](../../../../../docs/product/experience/reading-and-choosing.md#illustrations), [accessibility](../../../../../docs/product/experience/reading-and-choosing.md#accessibility); Story Play SP-206 to SP-218 (the passage `illustration` field and the request command); [web requirements](../../../../../packages/web/story-play/REQUIREMENTS.md#reading-and-choosing).
- **Contract with ILL-03:** `POST /api/stories/:storyId/passages/:number/illustration` with `{maximum}` answers 202; `GET` on the same path returns the image bytes (`Cache-Control: private, no-store`).
- **Open questions:** none.

## Scope

- **In scope:** `packages/web/story-play`: the illustration component, the request call, pending polling, tests, SPW-45 to SPW-48.
- **Out of scope:** API routes (ILL-03); asking from a past passage's page; a change notice on publication (server side, ILL-03).
- **Removed or replaced:** the passage view's inline text/option layout is unchanged; `onReadNew`/`offered` props of the screen's story section were folded into one prop to stay under the structure limit.

## Specification impact

| Specification | Disposition | Evidence or decision                                                           |
| ------------- | ----------- | ------------------------------------------------------------------------------ |
| Product       | unchanged   | already baselined                                                              |
| System        | unchanged   |                                                                                |
| Component     | changed     | web requirements SPW-45 to SPW-48; "illustration" no longer under Not required |

## Plan

One `Illustration` component renders the view's `illustration` field below the passage text (shown image, pending, unavailable, or the request control); the request is a separate small call posting the maximum the view reported, followed by a story read. A pending illustration is read again through the existing progress fallback.

## Verification plan

Vitest and MSW tests per state, the request body, the refusal display and the alternative text; eslint; `pnpm check:structure` for the package.

## Footprint

| Lines         | Expected added | Expected removed | Actual added | Actual removed |
| ------------- | -------------- | ---------------- | ------------ | -------------- |
| Product code  | 170            | 15               | 199          | 19             |
| Tests         | 150            | 0                | 163          | 0              |
| Documentation | 50             | 2                | 50           | 2              |

## Progress

Built and verified in the package.

## Verification record

- `pnpm test:fast` in the package: PASS, 38 passed, 2 todo (10 new, including the request on a past passage's page, so any published passage can be illustrated as the product requires); illustration tests in `test/illustration.test.tsx` cover absent, shown (alt, size, lazy, below text), failed image load, pending, failed, request with maximum, refusal, exhausted allowance.
- `pnpm exec eslint src test` and `tsc --noEmit` in the package: PASS. The refusal wording is now the choice's (`noticeText`), differing only in "Ask again".
- Pending polling (SPW-48): unverified, no interval test; a past passage's page re-reads on the same held backoff (tested: pending, then shown, two reads).
- Journey in a browser against the real API: NOT RUN (ILL-03 routes are built in parallel).
