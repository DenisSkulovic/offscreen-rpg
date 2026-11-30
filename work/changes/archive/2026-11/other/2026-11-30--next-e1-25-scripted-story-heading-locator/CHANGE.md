# NEXT-E1-25 | Scripted-story heading locator correction

**State:** Done (source) 2026-11-30 on `implementation/nextjs-foundation`; api-integration compile PASS; native qualification NOT RUN. **Base:** `eab87db52cdf71360d4b53017593671702f19f6b`. Worktree `change/next-e1-25-scripted-story-heading-locator`. [Group](../../../../../designs/archive/nextjs-foundation/implementation-record/README.md). Owner-assigned correction; no production change, install, native run or provider call.

## Observed native failure (input)

Native run 14/19 PASS. All three D cases reached the actual playable story, then failed a Playwright strict-mode violation: `getByText(scriptedOpeningTitle, { exact: true })` matched both the frame label and the h1. E2 no longer fails.

## Scope

`tools/api-integration/test/web-e1-qualification.integration.ts`, `startScriptedStory()` only: wait on `getByRole('heading', { name: scriptedOpeningTitle, exact: true, level: 1 })`. No other test, production or formatting change.
