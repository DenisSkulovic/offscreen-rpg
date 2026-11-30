# API-E1-05 | task queue

Base `579aa750333be3df2b7ca23b5c1328962d74a27a`; latest must recheck. Change Proposed, no selected task. [CHANGE](CHANGE.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md). Contract owners in [group](../../../../../designs/archive/api-foundation/implementation-record/README.md). Sequential T01 → T02 → T03; shared path lock: this Change coordinator, actual overlaps per group. No child parallelism; one writer, no shared generated output race.

## T01 | Monotonic process admission and actual promise set | PLANNER-PREPARED

DEPTH=PATCH

Requires: verified branch/HEAD and Change prerequisites.
May write: `apps/api/src/foundation/http/operation-gate.ts`, `apps/api/src/foundation/health/state.ts` (new).
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `docs/technical/platform/http-api-and-client-contracts.md#private-developer-api-foundation-e1`; `work/designs/open/api-foundation/RUNTIME.md#r2--one-client-owner-bounded-requests`.
Algorithm: Define one state object starting/serving/draining/stopped/failed, monotonic state transitions, cached probe timestamp+failure, startup/ready/liveness pure predicates. `OperationGate.tryAcquire(kind)` no queue; only serving+fresh ready, returns permit or static not-ready/busy; counters 2/6, track actual pending native promises and admitted chain settlement, one release after actual chain and every underlying promise settled. A stuck scope triggers failed/unready and shutdown callback, retains permit until actual settlement (never releases on response loss). Track probe outside request counts in same custody. Deadline and monotonic now injectable only in offline tests.
Test: None at this source gate; downstream PROOF names the behavioral owner.
Negative: Downstream proof owns the negative oracle; no live calls.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.


## T02 | Tracked scope with composed cancellation | PLANNER-PREPARED

DEPTH=PATCH

Requires: T01 accepted source receipt.
May write: `apps/api/src/foundation/http/rpc-scope.ts` (new).
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `apps/api/src/foundation/http/operation-gate.ts`; `apps/api/src/foundation/health/state.ts`; `work/designs/open/api-foundation/RUNTIME.md#r2--one-client-owner-bounded-requests`.
Algorithm: Create absolute deadline performance.now+12000 on admitted chain. Each RPC computes `remainingMs = operationDeadline - monotonicNow()`; if <=0 refuse before any native call. Compute `rpcBudgetMs = Math.min(5000, remainingMs)` once; native absolute deadline `wallNow()+rpcBudgetMs` (production wallNow=Date.now) and local per-RPC abort timer use that same budget. Compose AbortSignal.any(operation deadline, shutdown-at-deadline, RPC timer, observation disconnect); a dispatched submit excludes socket disconnect. Apply one connection.withAbortSignal + withDeadline(nativeDeadline), capture actual promise synchronously, attach rejection observer before race. Timer abort -> local classified refusal, wait <=1000ms for actual settlement, if unsettled mark unhealthy/fatal and keep tracked promise/permit until process failed. Clear timers/listeners on settlement; no new RPC after budget expired. Startup/probe uses explicit own budget within same tracker. No attempt/cancel retry. Connection close only after actual tracked work settles, unless hard process exits nonzero without clean claim.
Test: None at this source gate; downstream PROOF names the behavioral owner.
Negative: Downstream proof owns the negative oracle; no live calls.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.


## T03 | Concurrency and cancellation fixtures | PLANNER-PREPARED

DEPTH=PATCH

Requires: T02 accepted source receipt.
May write: `apps/api/test/foundation-gate.test.mjs` (new).
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `apps/api/src/foundation/http/operation-gate.ts`; `apps/api/src/foundation/http/rpc-scope.ts`; `apps/api/src/foundation/health/state.ts`.
Algorithm: Fake monotonic clock and controllable promises: 2/6 independent admission, 429 before effect, stale probe/unknown not-ready, concurrent abort scopes distinct, deadline before RPC no effect, late completion, never-settle retains permit and fails process, submit disconnect after dispatch not cancels, read disconnect abort, probe no overlap and 10s cutoff. Capture unhandled rejection negative. 08 executes. Record native withDeadline argument and local timer schedule using independent injected monotonic/wall clocks: remaining 9000 -> wall+5000 and 5000ms timer, 1800 -> wall+1800 and 1800ms timer, 0 or negative -> zero native calls/timers. Move wall clock between RPCs, not the monotonic deadline. Dispatched submit disconnect keeps the actual pending promise and permit, no Workflow cancel RPC; actual settlement alone releases.
Test: None at this source gate; downstream PROOF names the behavioral owner.
Negative: Downstream proof owns the negative oracle; no live calls.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.
