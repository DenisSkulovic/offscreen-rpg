# D08-E1-05 | task queue (planner candidate)

Base `2fe07fa06fdfd49fb887622329429d2e6867107b`. Planner candidate; no dispatch. Serial T01 → T02 → T03. Predecessors: none. [Construction](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/CONSTRUCTION.md); canonical HTTP/client/deployment sections. No shared generated output or runtime collision permitted.

## T01 | Closed web binding and literal routes | Planner candidate; independent readiness pending

DEPTH=PATCH

Requires: verified Change predecessor receipts and exact ABI postconditions in group graph. May write: `apps/web/src/server/d08-profile.ts`, `apps/web/next.config.ts`, `apps/web/proxy.ts`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `apps/web/src/server/web-profile.ts`, `apps/web/next.config.ts`, `apps/web/proxy.ts`; [WEB-CONSTRUCTION.md §W1](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/WEB-CONSTRUCTION.md); follow that section’s exact construction ABI and its canonical owner links.

Algorithm: Validate exact OFFSCREEN_D08_WEB_FIXTURE version/slot and compiled/runtime dev-slot binding; disabled other profiles. Exact three literal rewrite entries (not wildcard), proxy exact effective method/path including visible query separator, no legacy fallback. Next normalization before matcher is not raw wire fidelity.

Test / source gate: Source gate only; later test card and joint 11 own executable proof. No native action.

Negative discriminator: No local/release/default/foreign/invalid binding forwarding, unsupported method or visible alternate target refused.

Stop: any material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch before independent readiness, explicit commission and predecessor receipt.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

## T02 | Strict portable response parser | Planner candidate; independent readiness pending

DEPTH=PATCH

Requires: same Change T01 source receipt and exact postcondition; predecessor receipts remain valid. May write: `apps/web/src/features/developer-tools/d08-fixture/protocol.ts`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `apps/web/src/shared/api/web-transport.ts`, `apps/web/src/server/nest-reader.ts`, `apps/web/src/server/nest-errors.ts`; [WEB-CONSTRUCTION.md §W2](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/WEB-CONSTRUCTION.md); follow that section’s exact construction ABI and its canonical owner links.

Algorithm: Fixed literal route identifiers and typed DTOs; enforce <=4096 decoded bytes via stream reader, cancel on overrun, fatal UTF-8, strict exact fields, marked status/code pairs, owner tag only exact success and equal capture, no replacement. Fetch wrappers separately set redirect:error/no-store. No generic arbitrary URL.

Test / source gate: Source gate only; later test card and joint 11 own executable proof. No native action.

Negative discriminator: HTML/unmarked/304/redirect/malformed or oversized response unavailable, error tag invalid, marked valid 401/409 distinct.

Stop: any material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch before independent readiness, explicit commission and predecessor receipt.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

## T03 | Profile and protocol tests | Planner candidate; independent readiness pending

DEPTH=PATCH

Requires: same Change T02 source receipt and exact postcondition; predecessor receipts remain valid. May write: `apps/web/src/server/d08-profile.test.ts`, `apps/web/src/features/developer-tools/d08-fixture/protocol.test.ts`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `apps/web/src/server/web-profile.test.ts`, `apps/web/src/features/developer-tools/d08-fixture/protocol.ts`, `apps/web/next.config.ts`, `apps/web/proxy.ts`; [WEB-CONSTRUCTION.md §W4](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/WEB-CONSTRUCTION.md); follow that section’s exact construction ABI and its canonical owner links.

Algorithm: Vitest actual config/proxy functions and strict bounded reader with injected Response streams; exercise exact profile/slot/route methods, wrong statuses/code/tag/byte bounds and UTF-8. Real Next normalization proof assigned joint/native.

Test / source gate: Run the exact commands in PROOF.md from repo root, after this card’s test files exist. All assigned discriminators must pass; no native action.

Negative discriminator: No whole family wildcard; redirect/error cannot be trusted or fallback.

Stop: any material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch before independent readiness, explicit commission and predecessor receipt.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

