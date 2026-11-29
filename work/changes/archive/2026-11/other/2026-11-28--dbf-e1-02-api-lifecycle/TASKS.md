# DBF-E1-02 | tasks

Serial T01 → T02 → T03; API worktree only. Source preflight against main, no live services. Parent owns gate.

## T01 | Guard root startup
DEPTH=PATCH. May write `apps/api/src/main.ts`, new `apps/api/src/bootstrap/startup-custody.ts`, new `apps/api/test/startup-custody.test.mjs`. Read `main:main`, existing api-providers lifecycle hooks, [Root acquisition](EXECUTION.md#root-acquisition). Implement exact helper and closures; inject fake cache/app/DB and controlled rejection/close for tests per PROOF. No intermediate build, T03 gate. Stop if close semantics differ materially. Receipt startup/cleanup order and test names.

## T02 | Close partially acquired app/hub and pending LISTEN
DEPTH=PATCH. Requires T01. May write `apps/api/src/app.ts`, `apps/api/src/bootstrap/api-providers.ts`, `apps/api/src/modules/stories/story-update-hub.ts`, `apps/api/test/story-update-hub.test.mjs`, `apps/api/test/startup-custody.test.mjs`. Read createApp, StoryUpdateHubLifecycle, createStoryUpdateHub (ensureListening/subscribe/close), [Partial app ownership and LISTEN close race](EXECUTION.md#partial-app-ownership) (through end). Implement exact local custody and SSE termination, shared close, deferred pending acquisition. Implement H01 sticky disposal failure, one end owner, error listener before connect retained through end, gated callbacks, no replacement/reconnect on uncertain disposal; preserve original acquisition error while close rejects on disposal failure. Read [H01 contract](EXECUTION.md#physical-client-custody-and-disposal-failure-h01) and [attempt settlement](EXECUTION.md#attempt-and-close-settlement). Include both discriminating H01 fixtures in PROOF. No auth, route or external cache edits. No intermediate executable gate; T03. Stop if lifecycle API does not permit guarded Nest initialization or fixture demonstrates unsafe ownership. Receipt exact phase cases, failure identity and close-promise identity, end call counts, absence of later reconnect/recovery, safe error-event behavior and no false physical-absence claim.

## T03 | Focused integration of API changes
DEPTH=VERIFY. Requires T01/T02. Run PROOF gate from root. May fix only localized failures in T01/T02 owned files; no other package changes. Stop on unrelated or material defect, report actual result, no services or external calls. Parent reviews scoped diff and archives.
