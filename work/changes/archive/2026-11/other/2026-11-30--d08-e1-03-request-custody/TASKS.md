# D08-E1-03 | task queue (planner candidate)

Base `2fe07fa06fdfd49fb887622329429d2e6867107b`. Planner candidate; no dispatch. Serial T01 → T02 → T03. Predecessors: D08-E1-01, D08-E1-02. [Construction](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/CONSTRUCTION.md); canonical HTTP/identity sections. No shared generated output or runtime collision permitted.

## T01 | Bounded native receiver | Planner candidate; independent readiness pending

DEPTH=PATCH

Requires: verified Change predecessor receipts and exact ABI postconditions in group graph. May write: `apps/api/src/application/http/receive.ts`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `apps/api/src/application/http/route-policy.ts`, `apps/api/src/foundation/http/transport.ts`, `apps/api/test/web-v1-composition.test.mjs`; [API-CONSTRUCTION.md §A4](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/API-CONSTRUCTION.md); follow that section’s exact construction ABI and its canonical owner links.

Algorithm: Receive only framed message bytes, never later parsed request. Install listeners synchronously, validate complete/end, bounded <=1024, receive deadline <=2s clipped by 4s, unsafe unread refusal close and <=1s cleanup. Distinguish normal complete req.close/destroyed from premature abort and response loss. Return actual cleanup completion; no detached work.

Test / source gate: Source gate only; later test card and joint 11 own executable proof. No native action.

Negative discriminator: Truncated/oversize/error and loss never start auth; valid completed message survives ordinary close.

Stop: any material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch before independent readiness, explicit commission and predecessor receipt.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

## T02 | Exact permit chain | Planner candidate; independent readiness pending

DEPTH=PATCH

Requires: same Change T01 source receipt and exact postcondition; predecessor receipts remain valid. May write: `apps/api/src/application/http/request-lane.ts`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `apps/api/src/application/http/receive.ts`, `apps/api/src/application/http/response.ts`, `apps/api/src/application/identity/player.ts`, `apps/api/src/application/fixtures/contract.ts`; [API-CONSTRUCTION.md §A4](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/API-CONSTRUCTION.md); follow that section’s exact construction ABI and its canonical owner links.

Algorithm: One active identity object; phase, disposition, timers/listeners and actual promise local; synchronous acquire, busy429 vs drain/stuck503. Monotonic recheck immediately before receive/auth/invoke/project; 4s response, 20s diagnostic once, early timer rearm; actual promise and receive cleanup awaited, compare-and-clear once, stale callbacks no-op. On loss suppress later invocation/write. Drain latch and shared drain promise, static one-time drain start/settled callbacks for A5, no cancel-race substitution. Invoke pure owner/developer-specific fixture only after proof and match.

Test / source gate: Source gate only; later test card and joint 11 own executable proof. No native action.

Negative discriminator: Old A callback during B cannot poison; timed out/late reject still retains capacity, drain waits real settlement.

Stop: any material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch before independent readiness, explicit commission and predecessor receipt.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

## T03 | Custody source tests | Planner candidate; independent readiness pending

DEPTH=PATCH

Requires: same Change T02 source receipt and exact postcondition; predecessor receipts remain valid. May write: `apps/api/test/d08-request-lane.test.mjs`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `apps/api/src/application/http/request-lane.ts`, `apps/api/src/application/http/receive.ts`, `apps/api/src/application/http/response.ts`; [API-CONSTRUCTION.md §A4](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/API-CONSTRUCTION.md); follow that section’s exact construction ABI and its canonical owner links.

Algorithm: Deterministic deferred promises and monotonic clock, actual loopback receive events where possible. Cover all 18+4 model discriminators and actual cleanup, early timer/rearm, exact release/diagnostic, drain/loss/timeout. Model is not native DB proof.

Test / source gate: Run the exact commands in PROOF.md from repo root, after this card’s test files exist. All assigned discriminators must pass; no native action.

Negative discriminator: Complete close delayed proof -> 200; late response/abort/no release until actual work; no stale mutations.

Stop: any material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch before independent readiness, explicit commission and predecessor receipt.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

