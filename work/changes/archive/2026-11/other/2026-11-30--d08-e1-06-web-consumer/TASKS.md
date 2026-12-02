# D08-E1-06 | task queue (planner candidate)

Base `2fe07fa06fdfd49fb887622329429d2e6867107b`. Planner candidate; no dispatch. Serial T01 → T02 → T03. Predecessors: D08-E1-05. [Construction](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/CONSTRUCTION.md); canonical HTTP/client/deployment sections. No shared generated output or runtime collision permitted.

## T01 | Capture-bound browser transport | Planner candidate; independent readiness pending

DEPTH=PATCH

Requires: verified Change predecessor receipts and exact ABI postconditions in group graph. May write: `apps/web/src/features/developer-tools/d08-fixture/browser.ts`, `apps/web/src/shared/api/web-transport.ts`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `apps/web/src/shared/api/web-owner.ts`, `apps/web/src/shared/api/web-transport.ts`, `apps/web/src/features/developer-tools/d08-fixture/protocol.ts`; [WEB-CONSTRUCTION.md §W3](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/WEB-CONSTRUCTION.md); follow that section’s exact construction ABI and its canonical owner links.

Algorithm: Use existing capture/fence, before first await and at headers/body/return. Literal same-origin paths, redirect:error, no-store, same-origin credentials, capture owner header only, fixed canonical compute bytes, finite 5s client budget and suspension abort. Reuse existing endOwner coordination via narrow exported helper (no second coordinator); only validated marked 401/409 retire, protocol/network/503 suspend; no retry/fallback. Preserve old webFetch behavior.

Test / source gate: Source gate only; later test card and joint 11 own executable proof. No native action.

Negative discriminator: Retired capture cannot render or issue follow-on; 503/unmarked does not sign out; same-account new session mismatch.

Stop: any material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch before independent readiness, explicit commission and predecessor receipt.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

## T02 | Server reader and private proof page | Planner candidate; independent readiness pending

DEPTH=PATCH

Requires: same Change T01 source receipt and exact postcondition; predecessor receipts remain valid. May write: `apps/web/src/server/d08-reader.ts`, `apps/web/app/(authenticated)/d08-fixture/page.tsx`, `apps/web/src/features/developer-tools/d08-fixture/view.tsx`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `apps/web/src/server/viewer.ts`, `apps/web/src/server/api-origin.ts`, `apps/web/src/server/nest-reader.ts`, `apps/web/app/(authenticated)/chamber/page.tsx`, `apps/web/src/features/session/owner-page-boundary.tsx`; [WEB-CONSTRUCTION.md §W3](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/WEB-CONSTRUCTION.md); follow that section’s exact construction ABI and its canonical owner links.

Algorithm: Server-only exact dev binding and derived service origin, GET alpha/beta only, cookie/tag snapshot from requireViewer, redirect:error/no-store 5s full-body deadline, strict response parser; no generic nestFetch alias. Page notFound when disabled, existing OwnerPageBoundary with actual viewer tag; safe SSR fixtures via explicit reads and browser buttons for read/compute, no owner IDs in page payload, no product nav/second cache. Both read buttons only explicit action; 404 neutral.

Test / source gate: Source gate only; later test card and joint 11 own executable proof. No native action.

Negative discriminator: No private hydration on replaced tag; disabled/release/local page refuses; no credentials serialized.

Stop: any material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch before independent readiness, explicit commission and predecessor receipt.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

## T03 | Browser and SSR tests | Planner candidate; independent readiness pending

DEPTH=PATCH

Requires: same Change T02 source receipt and exact postcondition; predecessor receipts remain valid. May write: `apps/web/src/features/developer-tools/d08-fixture/browser.test.ts`, `apps/web/src/features/developer-tools/d08-fixture/view.test.tsx`, `apps/web/src/server/d08-reader.test.ts`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `apps/web/src/test/web-owner-fixture.tsx`, `apps/web/src/shared/api/web-transport.test.ts`, `apps/web/src/server/nest-reader.test.ts`, `apps/web/src/features/developer-tools/d08-fixture/view.tsx`; [WEB-CONSTRUCTION.md §W3/W4](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/WEB-CONSTRUCTION.md); follow that section’s exact construction ABI and its canonical owner links.

Algorithm: Test actual capture/retirement and private boundary, fixed origin/method, bounded body, response/status/redirect handling, SSR wrong purpose/profile and no fallback. Real C2 remains native.

Test / source gate: Run the exact commands in PROOF.md from repo root, after this card’s test files exist. All assigned discriminators must pass; no native action.

Negative discriminator: No target invocation after redirect; no private data rendering under retired owner.

Stop: any material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch before independent readiness, explicit commission and predecessor receipt.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

