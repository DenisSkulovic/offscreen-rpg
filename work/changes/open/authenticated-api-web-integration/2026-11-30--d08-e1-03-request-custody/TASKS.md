# D08-E1-03 | task queue (draft)

Base `c8820f03cc2f787932faf0f8cec1ee6c07b41427`. Proposed; no dispatch. Serial T01 → T02 → T03. Predecessors: D08-E1-01, D08-E1-02. [Construction](../CONSTRUCTION.md); canonical HTTP/identity sections. No shared generated output or runtime collision permitted.

## T01 | Bounded native receiver | Proposed (planner audit pending)

DEPTH=PATCH

Requires: Change predecessors and prior card source postcondition if any. May write: `apps/api/src/application/http/receive.ts`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `apps/api/src/application/http/route-policy.ts`, `apps/api/src/foundation/http/transport.ts`, `apps/api/test/web-v1-composition.test.mjs`; [construction mapping](../CONSTRUCTION.md) and its direct canonical section for this boundary.

Algorithm: Receive only framed message bytes, never later parsed request. Install listeners synchronously, validate complete/end, bounded <=1024, receive deadline <=2s clipped by 4s, unsafe unread refusal close and <=1s cleanup. Distinguish normal complete req.close/destroyed from premature abort and response loss. Return actual cleanup completion; no detached work.

Test / source gate: Source gate only; later test card and joint 11 own executable proof. No native action.

Negative discriminator: Truncated/oversize/error and loss never start auth; valid completed message survives ordinary close.

Stop: any material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch until exact mapping is complete and independent readiness/commission.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

## T02 | Exact permit chain | Proposed (planner audit pending)

DEPTH=PATCH

Requires: Change predecessors and prior card source postcondition if any. May write: `apps/api/src/application/http/request-lane.ts`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `apps/api/src/application/http/receive.ts`, `apps/api/src/application/http/response.ts`, `apps/api/src/application/identity/player.ts`, `apps/api/src/application/fixtures/contract.ts`; [construction mapping](../CONSTRUCTION.md) and its direct canonical section for this boundary.

Algorithm: One active identity object; phase, disposition, timers/listeners and actual promise local; synchronous acquire, busy429 vs drain/stuck503. Monotonic recheck immediately before receive/auth/invoke/project; 4s response, 20s diagnostic once, early timer rearm; actual promise and receive cleanup awaited, compare-and-clear once, stale callbacks no-op. On loss suppress later invocation/write. Drain latch and shared drain promise, no cancel-race substitution. Invoke pure owner/developer-specific fixture only after proof and match.

Test / source gate: Source gate only; later test card and joint 11 own executable proof. No native action.

Negative discriminator: Old A callback during B cannot poison; timed out/late reject still retains capacity, drain waits real settlement.

Stop: any material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch until exact mapping is complete and independent readiness/commission.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

## T03 | Custody source tests | Proposed (planner audit pending)

DEPTH=PATCH

Requires: Change predecessors and prior card source postcondition if any. May write: `apps/api/test/d08-request-lane.test.mjs`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `apps/api/src/application/http/request-lane.ts`, `apps/api/src/application/http/receive.ts`, `apps/api/src/application/http/response.ts`; [construction mapping](../CONSTRUCTION.md) and its direct canonical section for this boundary.

Algorithm: Deterministic deferred promises and monotonic clock, actual loopback receive events where possible. Cover all 18+4 model discriminators and actual cleanup, early timer/rearm, exact release/diagnostic, drain/loss/timeout. Model is not native DB proof.

Test / source gate: Assigned focused proof in PROOF.md; confirm exact command/fixture in final planner audit.

Negative discriminator: Complete close delayed proof -> 200; late response/abort/no release until actual work; no stale mutations.

Stop: any material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch until exact mapping is complete and independent readiness/commission.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

