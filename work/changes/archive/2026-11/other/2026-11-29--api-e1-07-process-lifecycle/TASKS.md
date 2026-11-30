# API-E1-07 | task queue

Base `579aa750333be3df2b7ca23b5c1328962d74a27a`; latest must recheck. Change Proposed, no selected task. [CHANGE](CHANGE.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md). Contract owners in [group](../../../../../designs/archive/api-foundation/implementation-record/README.md). Sequential T01 → T02 → T03; shared path lock: this Change coordinator, actual overlaps per group. No child parallelism; one writer, no shared generated output race.

## T01 | Lifecycle owner implementation | PLANNER-PREPARED

DEPTH=PATCH

Requires: verified branch/HEAD and Change prerequisites.
May write: `apps/api/src/foundation/main.ts`, `apps/api/src/foundation/lifecycle.ts` (new).
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `packages/platform/temporal-runtime/src/client.ts::createClientConnection`; `apps/api/src/foundation/app.module.ts`; `apps/api/src/foundation/http/operation-gate.ts`; `apps/api/src/foundation/health/state.ts`; `work/designs/open/api-foundation/RUNTIME.md#r3--explicit-nestexpress-transport-and-process-ownership`.
Algorithm: Export testable `runFoundation(deps)` and guarded actual main (no import-time startup). Install SIGINT/SIGTERM latch before parse/acquire, one generation, absolute 15s startup; acquire lazy owned reference, ensureConnected with API explicit options and 5s timeout, exact namespace check via scope, construct Nest (no enableShutdownHooks), configure transport/server before listen literal 127.0.0.1:3004, publish serving only after bound and verified readiness and no signal. `onNamespaceMismatch` fails generation. Readiness single serial timer at most one per 5s, no overlap, stale >10s or any failure unready; health local. Shutdown latch closes gate/marks unready immediately, stop timer, let already admitted native/handlers settle up to absolute 20s. Stop accepting new work (503 while listener drains), destroy remaining idle/incomplete sockets, app.close once after tracked settlement, then connection.close once. Track late startup acquisitions/Nest creation and dispose without publish; failure preserves primary/cleanup diagnostics static. Hard deadline aborts and destroys, exits nonzero if unsettled, no clean claim; process exit terminates stuck connection rather than falsely releasing. No competing server.close or SDK teardown hook. No Runtime.install, DB or legacy root import.
Test: None at this source gate; downstream PROOF names the behavioral owner.
Negative: Downstream proof owns the negative oracle; no live calls.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.


## T02 | Bounded local health probe | PLANNER-PREPARED

DEPTH=PATCH

Requires: T01 accepted source receipt.
May write: `apps/api/src/foundation/health/probe.ts` (new).
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `apps/api/src/foundation/health/controller.ts`; `apps/api/src/foundation/config.ts`; `infra/workloads/chart/templates/_helpers.tpl::offscreen-app.doc.deployment.agent-worker.dev`.
Algorithm: Fixed argv exactly startup|ready|live, native Node HTTP GET 127.0.0.1:3004/api/health/<kind>, no proxy/redirect/body/credentials, absolute <=800ms, response empty 200 -> exit0, anything else/dropped/oversize/error -> nonzero; destroy request/socket and no raw output. Chart exec command runs node compiled probe, timeoutSeconds 2. No external port or arbitrary URL.
Test: None at this source gate; downstream PROOF names the behavioral owner.
Negative: Downstream proof owns the negative oracle; no live calls.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.


## T03 | Lifecycle fixtures | PLANNER-PREPARED

DEPTH=PATCH

Requires: T02 accepted source receipt.
May write: `apps/api/test/foundation-lifecycle.test.mjs` (new).
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `apps/api/src/foundation/lifecycle.ts`; `apps/api/src/foundation/http/operation-gate.ts`; `packages/platform/temporal-runtime/src/client.ts`.
Algorithm: Inject fake client, fake clock and fake app startup/close; signal before acquisition/after acquire/during listen/active request, delayed acquisition, rejected startup, stale readiness, repeated signal and close failure, stuck abort -> nonzero no release/no clean stop. Test one actual owner close ordering, no leak of input/SDK errors. 08 runs and exercises real listener.
Test: None at this source gate; downstream PROOF names the behavioral owner.
Negative: Downstream proof owns the negative oracle; no live calls.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.
