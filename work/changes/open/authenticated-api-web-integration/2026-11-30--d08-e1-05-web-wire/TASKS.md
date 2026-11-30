# D08-E1-05 | task queue (draft)

Base `c8820f03cc2f787932faf0f8cec1ee6c07b41427`. Proposed; no dispatch. Serial T01 → T02 → T03. Predecessors: none. [Construction](../CONSTRUCTION.md); canonical HTTP/client/deployment sections. No shared generated output or runtime collision permitted.

## T01 | Closed web binding and literal routes | Proposed (planner audit pending)

DEPTH=PATCH

Requires: Change predecessors and prior card source postcondition if any. May write: `apps/web/src/server/d08-profile.ts`, `apps/web/next.config.ts`, `apps/web/proxy.ts`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `apps/web/src/server/web-profile.ts`, `apps/web/next.config.ts`, `apps/web/proxy.ts`; [construction mapping](../CONSTRUCTION.md) and its direct canonical section for this boundary.

Algorithm: Validate exact OFFSCREEN_D08_WEB_FIXTURE version/slot and compiled/runtime dev-slot binding; disabled other profiles. Exact three literal rewrite entries (not wildcard), proxy exact effective method/path including visible query separator, no legacy fallback. Next normalization before matcher is not raw wire fidelity.

Test / source gate: Source gate only; later test card and joint 11 own executable proof. No native action.

Negative discriminator: No local/release/default/foreign/invalid binding forwarding, unsupported method or visible alternate target refused.

Stop: any material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch until exact mapping is complete and independent readiness/commission.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

## T02 | Strict portable response parser | Proposed (planner audit pending)

DEPTH=PATCH

Requires: Change predecessors and prior card source postcondition if any. May write: `apps/web/src/features/developer-tools/d08-fixture/protocol.ts`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `apps/web/src/shared/api/web-transport.ts`, `apps/web/src/server/nest-reader.ts`, `apps/web/src/server/nest-errors.ts`; [construction mapping](../CONSTRUCTION.md) and its direct canonical section for this boundary.

Algorithm: Fixed literal route identifiers and typed DTOs; enforce <=4096 decoded bytes via stream reader, cancel on overrun, fatal UTF-8, strict exact fields, marked status/code pairs, owner tag only exact success and equal capture, no replacement. Fetch wrappers separately set redirect:error/no-store. No generic arbitrary URL.

Test / source gate: Source gate only; later test card and joint 11 own executable proof. No native action.

Negative discriminator: HTML/unmarked/304/redirect/malformed or oversized response unavailable, error tag invalid, marked valid 401/409 distinct.

Stop: any material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch until exact mapping is complete and independent readiness/commission.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

## T03 | Profile and protocol tests | Proposed (planner audit pending)

DEPTH=PATCH

Requires: Change predecessors and prior card source postcondition if any. May write: `apps/web/src/server/d08-profile.test.ts`, `apps/web/src/features/developer-tools/d08-fixture/protocol.test.ts`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `apps/web/src/server/web-profile.test.ts`, `apps/web/src/features/developer-tools/d08-fixture/protocol.ts`, `apps/web/next.config.ts`, `apps/web/proxy.ts`; [construction mapping](../CONSTRUCTION.md) and its direct canonical section for this boundary.

Algorithm: Vitest actual config/proxy functions and strict bounded reader with injected Response streams; exercise exact profile/slot/route methods, wrong statuses/code/tag/byte bounds and UTF-8. Real Next normalization proof assigned joint/native.

Test / source gate: Assigned focused proof in PROOF.md; confirm exact command/fixture in final planner audit.

Negative discriminator: No whole family wildcard; redirect/error cannot be trusted or fallback.

Stop: any material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch until exact mapping is complete and independent readiness/commission.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

