# D08-E1-02 | task queue (planner candidate)

Base `2fe07fa06fdfd49fb887622329429d2e6867107b`. Planner candidate; no dispatch. Serial T01 → T02 → T03. Predecessors: none. [Construction](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/CONSTRUCTION.md); canonical HTTP/identity sections. No shared generated output or runtime collision permitted.

## T01 | Extract existing native proof | Planner candidate; independent readiness pending

DEPTH=PATCH

Requires: verified Change predecessor receipts and exact ABI postconditions in group graph. May write: `apps/api/src/modules/auth/identity.ts`, `apps/api/src/modules/auth/native-player-proof.ts`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `apps/api/src/modules/auth/identity.ts`, `apps/api/src/modules/auth/web-owner-tag.ts`, `apps/api/src/modules/auth/auth.ts`; [API-CONSTRUCTION.md §A3](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/API-CONSTRUCTION.md); follow that section’s exact construction ABI and its canonical owner links.

Algorithm: Move current resolveNativePlayerProof implementation to API-internal resolveNativePlayerProof(auth:Auth,headers:Headers,secret:string):Promise<PlayerProof>; legacy method passes fromNodeHeaders unchanged. Keep exact validation, exceptions and tag algorithm; no changes to legacy requireUser, staff, fixed identity or context.

Test / source gate: Source gate only; 02 T03 owns the focused executable proof after extraction and actor land.

Negative discriminator: Native invalid/throw remain 401/503, same-session tag unchanged; legacy resolver cannot mint D08 proof.

Stop: any material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch before independent readiness, explicit commission and predecessor receipt.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

## T02 | D08 binding and actor | Planner candidate; independent readiness pending

DEPTH=PATCH

Requires: same Change T01 source receipt and exact postcondition; predecessor receipts remain valid. May write: `apps/api/src/application/config.ts`, `apps/api/src/application/identity/player.ts`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `apps/api/src/modules/auth/config.ts`, `apps/api/src/modules/auth/auth.ts`, `apps/api/src/modules/auth/native-player-proof.ts`; [API-CONSTRUCTION.md §A3](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/API-CONSTRUCTION.md); follow that section’s exact construction ABI and its canonical owner links.

Algorithm: Implement validated optional binding from OFFSCREEN_D08_API_FIXTURE, slot, namespace/origin/prefix trusted deployment inputs; no default enable, production/fixed identity refuse. Exact closed shape and distinct scalar IDs. D08 adapter uses only one detached cookie pair and trusted socket-derived IP; resolve native once, compare actual player tag constant time with presented valid player/staff tag; return trusted private account projection only on match. No universal actor export.

Test / source gate: Source gate only; later test card and joint 11 own executable proof. No native action.

Negative discriminator: Invalid binding, missing cookie, native 401/503, mismatch 409 and no legacy proof path.

Stop: any material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch before independent readiness, explicit commission and predecessor receipt.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

## T03 | Proof extraction tests | Planner candidate; independent readiness pending

DEPTH=PATCH

Requires: same Change T02 source receipt and exact postcondition; predecessor receipts remain valid. May write: `apps/api/test/d08-player.test.mjs`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `apps/api/src/modules/auth/native-player-proof.ts`, `apps/api/src/application/identity/player.ts`, `apps/api/src/application/config.ts`, `apps/api/test/web-v1-player-admission.test.mjs`; [API-CONSTRUCTION.md §A3](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/API-CONSTRUCTION.md); follow that section’s exact construction ABI and its canonical owner links.

Algorithm: Use controlled native promise and real HMAC helper (not production bypass), exact native header subset and both disable flags, owner A1/A2/B and staff tag, config refusal. Existing guarded admission regressions at joint.

Test / source gate: Run the exact commands in PROOF.md from repo root, after this card’s test files exist. All assigned discriminators must pass; no native action.

Negative discriminator: One native call; errors sanitized; no false grant by tag or fallback.

Stop: any material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch before independent readiness, explicit commission and predecessor receipt.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

