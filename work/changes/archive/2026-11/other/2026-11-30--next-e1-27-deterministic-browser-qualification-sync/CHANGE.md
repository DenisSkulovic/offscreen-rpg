# NEXT-E1-27 | Deterministic browser qualification synchronization

**State:** Done (source) 2026-11-30 on `implementation/nextjs-foundation`; api-integration compile PASS; native NOT RUN. **Base:** `a812910ab448584b4d1dcfdde42820a88ab1e053`. Worktree branch `change/next-e1-27-deterministic-browser-sync`. [Group](../../../../../designs/archive/nextjs-foundation/implementation-record/README.md). Owner assignment 2026-11-30. One file of test source; no child agents; no production change.

## Native receipt preserved (owner-operated, against `a812910ab`)

24 nodes, 18 passed, 6 failed including parent groups; suite 46162.583779 ms; owned PostgreSQL removed. Three failing leaves, all other leaves passed:

- C2: `response.text()` lost the RSC body during navigation.
- C3: main-frame `framenavigated` count was 2, not 1.
- D3: `sessionStorage` evaluation lost its execution context during navigation.

## Scope: `tools/api-integration/test/web-e1-qualification.integration.ts` only

1. **C2.** The existing `/stories` route handler intercepts the one non-prefetch RSC GET, fetches the real response once with `route.fetch({ maxRedirects: 0 })`, captures status and body, then `route.fulfill({ response })`. Asserted: GET, HTTP 200, B canary present, A absent from the captured body; browser-side delivery (`response.status()` 200, `response.finished()` null, `request.failure()` null, browser body equals captured body). Retained-document observer and eventual authorized B document checks unchanged. No Node fetch substitute, no synthetic response.
2. **C3.** `framenavigated` is no longer an oracle (soft navigations fire it). An `addInitScript` sentinel gives every document a unique identity; main-frame document requests (`isNavigationRequest`) and `load` events are counted. Required: initial document identity, one document request and one load survive renewal and the 60 s window. Exact refresh count, native success, same-tag bootstrap, expiry extension and authorized content unchanged. A failure reports every document request, load count and frame URL, so a real hard navigation surfaces its destination and cause instead of being waived.
3. **D3.** The expected-tag `/me` observation triggered by the owner-change wake is held (F3 pattern). The original document suspends (every `EventSource` closed, sentinel unchanged, no document request) before the newer envelope is seeded at the same key. The held PUT is asserted to be a genuine HTTP 202, then released while the activation is suspended and the observation is held; delivery is distinguished from transport cancellation (`fulfill` error, `requestfinished` versus `requestfailed`, failure text). Pointer bytes verified in that stable document after a macrotask flush, then the observation is released, the replacement document request is awaited, quiet-interval settled, its sentinel differs, and the pointer is verified again. Both latches released in `finally`. No navigation suppression, evaluate retries or mocked authorization.

Not changed: every other specimen; no additional scenarios. No Docker, database reset, dependency installation, native execution or `main` merge.
