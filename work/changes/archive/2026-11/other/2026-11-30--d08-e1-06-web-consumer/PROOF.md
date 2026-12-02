# D08-E1-06 | assigned proof

**State:** Source gate PASS 2026-12-01 at `a118c60e9`: `pnpm --filter @offscreen/web exec vitest run` browser.test.ts, view.test.tsx and d08-reader.test.ts 36/36. next build, browser and native NOT RUN. Refined proof cases and ownership: [WEB-CONSTRUCTION.md](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/WEB-CONSTRUCTION.md). Source construction gate, focused test gate and later qualification distinct. From repo root: `pnpm --filter @offscreen/web exec vitest run src/features/developer-tools/d08-fixture/browser.test.ts src/features/developer-tools/d08-fixture/view.test.tsx src/server/d08-reader.test.ts`.

| Task | Required discriminator |
| --- | --- |
| T01 | Retired capture cannot render or issue follow-on; 503/unmarked does not sign out; same-account new session mismatch. |
| T02 | No private hydration on replaced tag; disabled/release/local page refuses; no credentials serialized. |
| T03 | No target invocation after redirect; no private data rendering under retired owner. |

Only test owner runs its assigned checks; other cards carry source postconditions. Joint 11 owns whole selected source/legacy integration; 12 owns maintained native harness, not permission to run it. Record exact SHA, installed pins where relevant, command, status and case results. Stop on failed indispensable gate or material mismatch, retain unrun evidence as NOT RUN. Do not claim fixture, model, source or sandbox contrast is native slot adoption. [Permanent proof programme](../../../../../../docs/technical/platform/verification-programmes.md#d08-authenticated-application-integration-e1).
