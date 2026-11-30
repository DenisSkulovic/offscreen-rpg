# D08-E1-02 | task queue (draft)

Base `c8820f03cc2f787932faf0f8cec1ee6c07b41427`. Proposed; no dispatch. Serial T01 → T02 → T03. Predecessors: none. [Construction](../CONSTRUCTION.md); canonical HTTP/identity sections. No shared generated output or runtime collision permitted.

## T01 | Extract existing native proof | Proposed (planner audit pending)

DEPTH=PATCH

Requires: Change predecessors and prior card source postcondition if any. May write: `apps/api/src/modules/auth/identity.ts`, `apps/api/src/modules/auth/native-player-proof.ts`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `apps/api/src/modules/auth/identity.ts`, `apps/api/src/modules/auth/web-owner-tag.ts`, `apps/api/src/modules/auth/auth.ts`; [construction mapping](../CONSTRUCTION.md) and its direct canonical section for this boundary.

Algorithm: Move current resolveNativePlayerProof implementation to API-internal resolveNativePlayerProof(auth:Auth,headers:Headers,secret:string):Promise<PlayerProof>; legacy method passes fromNodeHeaders unchanged. Keep exact validation, exceptions and tag algorithm; no changes to legacy requireUser, staff, fixed identity or context.

Test / source gate: Assigned focused proof in PROOF.md; confirm exact command/fixture in final planner audit.

Negative discriminator: Native invalid/throw remain 401/503, same-session tag unchanged; legacy resolver cannot mint D08 proof.

Stop: any material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch until exact mapping is complete and independent readiness/commission.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

## T02 | D08 binding and actor | Proposed (planner audit pending)

DEPTH=PATCH

Requires: Change predecessors and prior card source postcondition if any. May write: `apps/api/src/application/config.ts`, `apps/api/src/application/identity/player.ts`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `apps/api/src/modules/auth/config.ts`, `apps/api/src/modules/auth/auth.ts`, `apps/api/src/modules/auth/native-player-proof.ts`; [construction mapping](../CONSTRUCTION.md) and its direct canonical section for this boundary.

Algorithm: Implement validated optional binding from OFFSCREEN_D08_API_FIXTURE, slot, namespace/origin/prefix trusted deployment inputs; no default enable, production/fixed identity refuse. Exact closed shape and distinct scalar IDs. D08 adapter uses only one detached cookie pair and trusted socket-derived IP; resolve native once, compare actual player tag constant time with presented valid player/staff tag; return trusted private account projection only on match. No universal actor export.

Test / source gate: Source gate only; later test card and joint 11 own executable proof. No native action.

Negative discriminator: Invalid binding, missing cookie, native 401/503, mismatch 409 and no legacy proof path.

Stop: any material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch until exact mapping is complete and independent readiness/commission.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

## T03 | Proof extraction tests | Proposed (planner audit pending)

DEPTH=PATCH

Requires: Change predecessors and prior card source postcondition if any. May write: `apps/api/test/d08-player.test.mjs`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `apps/api/src/modules/auth/native-player-proof.ts`, `apps/api/src/application/identity/player.ts`, `apps/api/src/application/config.ts`, `apps/api/test/web-v1-player-admission.test.mjs`; [construction mapping](../CONSTRUCTION.md) and its direct canonical section for this boundary.

Algorithm: Use controlled native promise and real HMAC helper (not production bypass), exact native header subset and both disable flags, owner A1/A2/B and staff tag, config refusal. Existing guarded admission regressions at joint.

Test / source gate: Assigned focused proof in PROOF.md; confirm exact command/fixture in final planner audit.

Negative discriminator: One native call; errors sanitized; no false grant by tag or fallback.

Stop: any material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch until exact mapping is complete and independent readiness/commission.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

