# D07-E1-07 | assigned source/offline proof

Planning-time status NOT RUN; actual results are recorded at the end of this file. Root cwd, installed pinned tools only; no network install, real network/service, browser app, provider calls, DB or dev-slot. Vitest `// @vitest-environment node` actual native Fetch Response, TextEncoder and Web Streams; test-owned global fetch stub and real `OwnerFence`. Use independent UUIDv4 literals with letters and actual D04-valid DTO fixtures; assert shape accepted by actual D04 parser before crossed correlation tests where discriminating. Restore timers/globals and release all test-controlled barriers in finally. No arbitrary sleeps: use explicit entered/cancelled/settled promises or controlled monotonic clocks.

```bash
pnpm exec turbo run build --filter=@offscreen/story-interface...
pnpm --filter @offscreen/web exec vitest run src/shared/api/narrative-exchange.test.ts src/shared/api/narrative-browser.test.ts src/shared/api/narrative-response-frame.test.ts src/features/developer-tools/d08-fixture/protocol.test.ts src/features/developer-tools/d08-fixture/browser.test.ts
pnpm --filter @offscreen/web exec tsc --noEmit
pnpm repo:module-graph
```

T01 can run its single test file before T02; final combined run is gate. Existing pinned workspace tsconfig includes generated Next types if present; if missing generated declarations cause typecheck failure, use existing `pnpm --filter @offscreen/web run typecheck` (local-compat Next typegen, no server); report real results. No broad build or unrelated API suite. Existing 03/D08 tests unchanged.

| Vector | Required observable |
| --- | --- |
| All seven canonical routes, GET null, PUT valid opening/decision, full 24000-code-unit legal multibyte/escape-heavy prompt | exact path/method/request cap, exact detached body after original input mutated, roundtrip validation, immutable prepared request; same bytes on re-use, no regenerated key/body |
| Crossed key/campaign/kind, wrong method, absolute or alternate target, extra fields, invalid scalar, oversized/noncompact prepared body, GET with body | null and zero fetch; actual public framing and DTO validator used |
| Native Response 200/202 for legal receipt states, all five GET DTOs, wrong status/key/campaign/sequence/page | typed correlated success only, exact original command used; negative D04-valid DTO rejected by route correlation, not just malformed shape |
| Marked errors for every exact D08 host code and D04 domain code, wrong status/code/route, extra field, owner echo | exact distinct host/domain outcome; domain 409 and domain 503 distinct from host owner-change/unavailable; host 404 distinct from domain not-found; no raw text |
| Redirected/opaque/error, wrong/missing marker/type/tag, malformed or compressed body, invalid encoding, 304, invalid UTF8/BOM/noncompact bytes, over-cap | protocol, no DTO; body cancelled without pull on invalid headers, actual cancel awaited; real 03 cap+1 and error cap 1024; declared content length ignored for decoded cap |
| Native stream late read/cancel with abort or failed cleanup, actual reader result rejection | consumer waits real cleanup, never accepts payload after abort or cleanup failure; no raw errors; null body safe protocol; no second reader |
| Browser GET/PUT, exact fetch init, frozen body, canonical URL incl literal cursor colons, same-origin owner header, no explicit cookie/origin, no fallback | one call exactly, valid outcome, actual settled; invalid/staff/retired/aborted preflight started=false and zero calls |
| Sync fetch throw/rejection and unmarked response | started=true, sanitized unavailable/protocol; same current owner suspend, no automatic retry; not falsely not-started |
| Marked host 401 and owner-change 409 vs domain 409/503, host 404/429, host 503 | existing test coordinator ends owner only for exact 401/owner-change, suspend on protocol/host unavailable, no suspend/retire for legal domain refusal or ordinary host refusal; no owner adoption |
| Fetch deliberately unresolved beyond 5s, timer delayed at monotonic check, abort during pending fetch, late response | result settles logically unavailable/cancelled, actual settled remains pending until actual fetch resolution/rejection and late body cancellation; prove late body cancel called exactly once with deferred actual cancel promise; no late payload/owner mutation |
| Abort after headers while actual read/cancel pending, overflow or invalid header cancellation deferred | logical result may settle early, actual settled remains pending until real 03 cancellation/cleanup; cleanup failure never success; no raw exception; no abandoned streams |
| Same fence suspended then resumed, old fetch/body settles after new capture, user cancellation, stale timers | old outcome cannot become success or retire/suspend fresh capture; actual old settled completes independently; no new fetch/retry from old callback; hooks removed after actual settlement |

One discriminating test-only mutation: in compiled/test-local implementation replace actual settlement await with logical-result-only completion (or use mutation of the actual await expression under test, restore exact source afterward). At least one deferred-fetch or delayed-cancel vector must fail; if mutation not caught, add a focused vector before join. No persistent mutation or fake proof. Use focused tests, no broad adversarial audit.

Gate: exact four new paths, no existing source/manifest/lockfile change. Filtered build, focused tests and web typecheck PASS. Global `repo:module-graph` inherited sole hard error `forbidden-authority-writer-import` at story-engine action-executions.ts:44 permitted for isolated source join only on verified differential vs archived 06 (1392 source edges): no new/affected hard errors, unresolved/undeclared new edge, SQL-free closure violation or graph exception; report actual graph status and delta. Existing global clearance mandatory before main integration/activation. Actual browser/Next effective-target/SSR proof, H01 same-document flight token/store, resource monotonicity, root/genuine D04 authority, combined extrema/native M1 remain downstream. Archive exact receipts, join and publish only to D07 Design branch, verify remote and packet placement before retirement.

## Recorded results (2026-12-02)

Source candidate `12ebcd49c249078e3343b2501aa48d7feaa69fdc` on `change/d07-e1-07-browser-transport`, base `565c49b2a3c7767abce85d17bb36222873f5c8b8`; diff is exactly the four new paths.

| Check | Result |
| --- | --- |
| `pnpm exec turbo run build --filter=@offscreen/story-interface...` | PASS (6/6 tasks) |
| Assigned five-file Vitest run (exchange, browser, 03 frame, D08 protocol, D08 browser) | PASS, 5 files / 137 tests (new exchange 11 and browser 9; existing three unchanged) |
| `pnpm --filter @offscreen/web run typecheck` (Next typegen plus `tsc`) | PASS after `turbo build --filter='@offscreen/web^...'` (9/9); the first run before that build failed only on unbuilt sibling packages with zero narrative errors |
| Settlement mutation | replacing the actual `settled` promise with the logical result failed 3 browser vectors (deadline, caller abort, abort after headers); restored, 9/9 |
| Archived 06 baseline `pnpm repo:module-graph` | FAIL inherited: sole hard error `forbidden-authority-writer-import` at `packages/story-engine/src/campaign/action-executions.ts:44`; 1392 source edges |
| Post-source `pnpm repo:module-graph` | **FAIL — inherited**, same sole hard error, no warnings |
| Differential non-regression | PASS: hard-error and warning sets identical to the baseline; source edges 1392 → 1397 (the new files' public story-interface, frame-reader, owner and transport imports); no unresolved, undeclared or forbidden import, no exception |

Honest limits: the vectors use native Node `Response` and `ReadableStream` with a test-owned fetch stub and the real `OwnerFence`; no browser, Next effective target, network or server was exercised. Readiness-deferred M1/L1/L2 are recorded in Pass 07. Global graph clearance remains mandatory before main integration.
