# D07-E1-03 | focused response-frame proof

Planning-time status: NOT RUN; actual results are recorded at the end of this file. Use native WHATWG `ReadableStream`, `AbortController` and `TextEncoder`; Vitest test file uses `// @vitest-environment node` for real Node Web Streams. Actual installed named `@offscreen/story-interface/narrative-wire` export, never a mock or source-path alias. Root cwd:

```bash
pnpm exec turbo run build --filter=@offscreen/story-interface...
pnpm --filter @offscreen/web exec vitest run src/shared/api/narrative-response-frame.test.ts
pnpm repo:module-graph
```

| Vector | Required observable |
| --- | --- |
| Fragmented compact JSON, including split multibyte UTF-8 | Exact decoded value; stream unlocks, ordinary end never calls cancel, actual checkpoint before reading and after each read/final decode |
| Each response cap exact literal quoted ASCII string, then cap+1 across chunks | Exact cap succeeds; overflow returns size, no partial decode, no second read after refusal, cancel once and unlock |
| Null body, invalid runtime cap cast (2048), invalid chunk (cast only in test), stream error, already foreign-locked stream | Framing; no payload/error leak; no foreign reader cancellation or unlock; report cleanup-failed where cancellation/lock acquisition fails |
| Noncompact whitespace, duplicate keys, invalid UTF-8, BOM | Framing via actual 01 decoder, no parallel parser |
| Already aborted before start, abort during pending actual read | Reject fixed AbortError; no further checkpoint/decode or read after abort, actual cancel called once |
| Deferred native underlying-source cancellation, abort pending read | Logical abort rejects while settlement still pending; release the deferred cancel, then settlement resolves and lock unlocks. Assert actual cancel entered and actual read was pending before abort; no timer-based assumption. |
| Deferred cancellation on overflow | Logical size refusal arrives, actual settlement remains pending until explicit deferred cancel release; no extra read/copy, cancel exactly once |
| Underlying cancellation rejects | Logical failure preserved, settlement cleanup-failed, lock released; no unhandled rejection |
| Caller checkpoint throws before first read or after a delivered chunk, and on complete end | Reject exact error object, no later read/decode/publication; cancel once if unfinished, no cancel after complete end, lock releases after actual cleanup |

Use small deferred promises and explicit barriers, bounded cases only; resolve test cancellation latches in finally so no dangling fixture. Do not equate abort with durable settlement. The test-local stream source may count pulls but must distinguish native prefetch from actual reader calls (use `highWaterMark:0` or instrument the real reader's read); never infer no reader call from an unrelated pull count. Assert `body.locked` true while deferred cancellation pending and false after settlement. No broad suite or real network. No production test hooks.

Required: build PASS, focused tests PASS, exact two source/test paths and no manifest changes, no new or affected graph error, no new SQL-free closure violation or exception. Graph inherited `forbidden-authority-writer-import` at story-engine action-executions.ts:44 permitted for this isolated intermediate join only if exact hard-error set is unchanged from the verified 01 target baseline (reuse the archived differential evidence when exact); report global FAIL, not PASS. Unexpected graph/build failure stops affected join. Global clearance still required before main integration/activation. Actual browser/SSR fetch, redirect/headers/status/DTO/owner correlation, combined deadline/flight semantics, Vite/browser packaging and native M1 remain downstream. This native Node stream test is not browser/host qualification.

## Recorded results (2026-12-02)

Source candidate `7de08c8024fdba11a3844a7d5de1bcc713e98d52` on `change/d07-e1-03-response-frame`, target base `54751d726dd0dd966b3f8ecc9c71e90bd7ff2d1d`; diff is exactly the two permitted new paths.

| Check | Result |
| --- | --- |
| `pnpm exec turbo run build --filter=@offscreen/story-interface...` | PASS (6/6 tasks) |
| `pnpm --filter @offscreen/web exec vitest run src/shared/api/narrative-response-frame.test.ts` | PASS, 19/19 (native Node Web Streams, `highWaterMark: 0`; includes deferred-cancel abort and overflow, rejected cancel, foreign lock, checkpoint-throw and decoder-refusal vectors) |
| `pnpm repo:module-graph` (global) | **FAIL — inherited**: sole hard error `forbidden-authority-writer-import` at `packages/story-engine/src/campaign/action-executions.ts:44` |
| Differential non-regression | PASS: hard-error set and warning set identical to the 01 candidate result recorded in the archived D07-E1-01 proof (`forbidden-authority-writer-import` only); the sole difference is source edges 1381 → 1382 (the new import of `@offscreen/story-interface/narrative-wire`); no new hard error, SQL-free closure violation or graph exception |

Global graph clearance remains mandatory before D07/D09 main integration and activation; the correction belongs to the story-engine authority-boundary owner. The readiness-deferred items remain open: M1 (adapter must map any rejection to unavailable/protocol outcome and never surface the raw error), L1 (errored source stream reports `cleanup-failed`, asserted by the test), L2 (happy-dom setup tolerated `@vitest-environment node`; no config edit). Fetch/header/DTO/owner/flight and native browser/SSR proof remain NOT RUN.
