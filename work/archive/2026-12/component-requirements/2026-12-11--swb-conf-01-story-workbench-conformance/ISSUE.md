# SWB-CONF-01 | The story workbench meets its requirement set

**Type:** Improvement (maintenance against the baseline)
**State:** Done, 2026-12-11. Squash-merged to `main`.
**Parent:** [Component requirements](../../../../open/component-requirements/EPIC.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-11 (in conversation): align the web packages' code to their sets.

## Requirements

Judged against the unchanged [story-workbench set](../../../../../packages/web/story-workbench/REQUIREMENTS.md), SWB-1 to SWB-23.

## Result

| Statement | Change                                                                                                                                                                                                                                                                                             |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SWB-1     | `loadCanInspect` reads through `@offscreen/web-http/server` (one attempt, its deadline) with a schema that requires a boolean `inspect`; only a 404 is absent, anything else throws. The dev route has a loading state.                                                                            |
| SWB-16    | Every panel uses one `ReadFailed` (design-system alert with "Try again"); a failed read hides the rows and never shows an empty or counted section; a section with no rows says so; loading is announced through one persistent polite status region beside the panel toggles, whose text changes. |
| SWB-19    | One outline on the deep link: the page `h1` above the panels, panels `h2`, sections `h3`. When concealment removes the panels, focus in them (or already lost) moves to the focusable centre without scrolling. Embedded: not built (the documents panel precedes the player's `h1` in DOM order). |
| SWB-20    | Coverage labels are the design-system `Badge`; the "Go to Now" link uses the link token. The marker's "native select" was stale: the attempt selector was already the design-system `Select`.                                                                                                      |
| SWB-21    | The address owns the selected attempt and tab, read with `useSearchParams` and written with `history.pushState` (Next's shallow history integration), in both the deep link and the embedded panels. Marked unverified, not met.                                                                   |
| SWB-15    | Withheld bodies, diffs and the working tree now say why they are unavailable (a todo test became a real test).                                                                                                                                                                                     |

**Markers changed:** removed `(not built…)` from SWB-1, SWB-16 and SWB-20; SWB-19's reason now names the embedded outline; SWB-21's `(not built…)` became `(unverified: …)` because it is proven only against a navigation stand-in, not in a real browser.

**Removed:** `useForgetOnUnmount` (`gcTime: 0` already drops the reads); the `initial` prop and `WorkbenchSelection` type (the page no longer reads search parameters); the in-render selection reset; the effect that loaded saved panels (now `useSyncExternalStore`, with the choice in component state); the `nextPreview` export and the test that called it (preview assembly is proven through the stream instead); the `usdOfMicro` export.

**Outside the package:** `apps/web/app/(authenticated)/dev/stories/[storyId]/page.dev.tsx` stops passing `initial`; a new `loading.dev.tsx` gives the route a loading state.

**Not built:** SWB-19 for the embedded layout. **Unverified:** SWB-21 in a real browser.

## Review

An independent review of the first candidate found: a failed rows read showed the alert together with "No steps recorded" and section counts (High); the embedded documents panel's heading precedes the player's `h1` (Medium); loading was announced by a status element that appeared with its text (Medium); `startRead`'s purpose, focus moving with scroll and from the page body, and tests clearing `sessionStorage` instead of `localStorage` (Low). Corrections: the timeline is not rendered after a failed read; the embedded outline is marked not built with an expected-failure test; one persistent status region receives the loading text; `startRead` stays because `@typescript-eslint/no-floating-promises` runs with `ignoreVoid: false`; focus moves with `preventScroll` and the panel-control branch has its own test; the panel choice left module state and tests clear `localStorage`.

## Verification

story-workbench 50 PASS, 1 expected failure; typecheck clean (package and `apps/web`); eslint clean on story-workbench and the dev route; `check:structure --prune` PASS, nothing made worse. Journey NOT RUN.
