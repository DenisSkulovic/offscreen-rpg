# API-E1-02 | task queue

Base `579aa750333be3df2b7ca23b5c1328962d74a27a`; latest must recheck. Change Proposed, no selected task. [CHANGE](CHANGE.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md). Contract owners in [group](../../../../../designs/archive/api-foundation/implementation-record/README.md). Sequential T01 → T02 → T03; shared path lock: this Change coordinator, actual overlaps per group. No child parallelism; one writer, no shared generated output race.

## T01 | Client-only ownership API | PLANNER-PREPARED

DEPTH=PATCH

Requires: verified branch/HEAD and Change prerequisites.
May write: `packages/platform/temporal-runtime/src/client.ts` (new), `packages/platform/temporal-runtime/package.json`.
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `packages/platform/temporal-runtime/src/host.ts::openTemporalHost`; `packages/platform/temporal-runtime/package.json`; `work/designs/open/api-foundation/RUNTIME.md#r2--one-client-owner-bounded-requests`.
Algorithm: Export `createClientConnection({address,namespace,connectTimeout,interceptors,channelArgs})` returning owned `{connection, connect():Promise<Client>, close():Promise<void>}`. Synchronously Connection.lazy; validate explicit address/namespace and finite timeout; do not initiate I/O on import. Memoize connect promise (one ensureConnected -> Client, no second generation); reject connect after closing. Memoize close promise, close exact acquired Connection once; no fallback/default namespace, no runtime install or Worker import. Process owner must await tracked borrower/acquisition settlement before close; if ensureConnected rejects, caller still owns handle. Do not close behind caller; document contract. Add ./client subpath export, root unchanged.
Test: None at this source gate; downstream PROOF names the behavioral owner.
Negative: Downstream proof owns the negative oracle; no live calls.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.


## T02 | Shared namespace assertion | PLANNER-PREPARED

DEPTH=PATCH

Requires: T01 accepted source receipt.
May write: `packages/platform/temporal-runtime/src/client.ts`, `apps/agent-worker/src/admission.ts`.
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `apps/agent-worker/src/admission.ts::verifyNamespace` and `NamespaceProbeClient`; `packages/platform/temporal-runtime/src/client.ts` from T01.
Algorithm: Export `namespaceRefusal(response:unknown, expected:{namespace:string;namespaceId:string}): null | "namespace-unreadable"|"namespace-mismatch"|"namespace-state"`, exact current record/name/id/REGISTERED semantics. Replace only Worker response predicate with shared pure assertion result translated to existing Refusal; leave CLI/daemon scoped timeout, raw native call, bundle and pins unchanged. API will call predicate within its own tracked scope. No additional connection or runtime root import.
Test: None at this source gate; downstream PROOF names the behavioral owner.
Negative: Downstream proof owns the negative oracle; no live calls.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.


## T03 | Focused ownership fixtures | PLANNER-PREPARED

DEPTH=PATCH

Requires: T02 accepted source receipt.
May write: `packages/platform/temporal-runtime/test/client.test.mjs` (new).
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `packages/platform/temporal-runtime/src/client.ts`; `packages/platform/temporal-runtime/test/host.test.mjs`; `work/designs/open/api-foundation/RUNTIME.md#r2--one-client-owner-bounded-requests`.
Algorithm: Add injectable factory at test seam (constructor parameter or exported function with explicit deps), production path fixed native lazy. Test lazy before connect, one native ensureConnected/Client, rejection retains owner and close once, repeated close coalesces, late connect after close refuses, close failure propagated, namespace valid/name/id/state/missing negative. No fake native success claim. Build/link/check at 08 once.
Test: None at this source gate; downstream PROOF names the behavioral owner.
Negative: Wrong namespace and failed acquisition cannot return a ready client; no double close.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.
