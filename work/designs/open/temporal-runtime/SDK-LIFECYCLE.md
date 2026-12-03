# TMP-D01 | Pinned SDK lifecycle and first evolution

**Standing:** Proposed refinement of [DESIGN](DESIGN.md), not ratified or commissioned. Source reviewed on remote `main` at `0eac6c0da3dae9d62785922c24ef07b1ca23bf28` on 2026-12-03. This supplement resolves the plain native Worker lifecycle, not the standalone AI integration's plugin compatibility. No implementation or live operation authorized. Local dirty files and installed dependencies were not observable.

## 1. Evidence from the exact SDK version

`@temporalio/worker` is pinned to 1.24.0 in the workspace. Retrieved upstream TypeScript source at tag `v1.24.0`, not the moving `main` or newer API documentation:

| Source / blob | Consequence for our design |
| --- | --- |
| [worker.ts:512–590](https://github.com/temporalio/sdk-typescript/blob/v1.24.0/packages/worker/src/worker.ts#L512-L590), blob `8dd48c31de14522c1bb7061fd8efff8836eff372` | `create` applies plugins, compiles/bundles workflows, constructs the native Worker, registers its reference on the connection, and returns a Worker. It is not yet polling. A supplied external connection remains caller-owned. No public abort parameter on `create`. |
| [worker.ts:882–914](https://github.com/temporalio/sdk-typescript/blob/v1.24.0/packages/worker/src/worker.ts#L882-L914) | Native state and status are publicly readable; no need to mirror a seven-state host. |
| [worker.ts:980–1040](https://github.com/temporalio/sdk-typescript/blob/v1.24.0/packages/worker/src/worker.ts#L980-L1040) | `shutdown` is legal only in `RUNNING`; transitions to `STOPPING`, initiates native shutdown, then `DRAINING`. Native force-shutdown observation ends at `DRAINED`, not proof of whole-process resource release. |
| [worker.ts:2150–2225](https://github.com/temporalio/sdk-typescript/blob/v1.24.0/packages/worker/src/worker.ts#L2150-L2225) | `runUntil` combines execution and an inner promise; its inner-finally only requests shutdown if state is `RUNNING`. It is not an abortable initialization or a solution for a plugin that defers entry to native run. |
| [worker.ts:2235–2333](https://github.com/temporalio/sdk-typescript/blob/v1.24.0/packages/worker/src/worker.ts#L2235-L2333) | Without run hooks, `runInternal` synchronously enters `RUNNING` before its first await. A Worker can run once. Its promise settles after finalization and reference release; finalization can itself fail. Plugins can wrap `run` and change timing. |
| [connection.ts:226–261](https://github.com/temporalio/sdk-typescript/blob/v1.24.0/packages/worker/src/connection.ts#L226-L261), blob `3a90cb261ad3636fd404ed7aa52081b8f4fd16de` | `NativeConnection.connect` eagerly acquires a connection without an exposed startup abort parameter. `close` refuses while a Worker holds a reference. There is no public discard/dispose method on a never-run Worker. |
| [worker-options.ts:36–160](https://github.com/temporalio/sdk-typescript/blob/v1.24.0/packages/worker/src/worker-options.ts#L36-L160), [plugin hooks:1296–1327](https://github.com/temporalio/sdk-typescript/blob/v1.24.0/packages/worker/src/worker-options.ts#L1296-L1327), blob `9e56b66a1275cfb331bb22854a804cf117033941` | Native options can contain a caller connection, optional namespace default, task queue, native workload registrations and plugins. Plugin configuration can replace options; run hooks can defer native startup. This is a real compatibility seam, not a reason to build a plugin framework. |

Source inspection is not execution proof. No SDK package was installed, compiled or run here. Verify installed version and test actual behavior during construction. Do not copy SDK internals or invoke protected methods. Keep the existing conservative rule on rejected runs: the finally path tries to release native references even if finalization failed, so absence of a connection reference alone is not sufficient evidence of clean termination.

## 2. First bounded evolution: plain native Worker

Keep the one package and separate `/client`, `/worker` entrypoints. Retain the old root and `host.ts` until migration is complete. `client.ts` and its borrower-settlement contract remain unchanged. The transitional probe is the first app consumer; WRK-03 removes it and qualifies the parked host with test-only fixtures. Plain, Agents and typed-inference qualification consumers stay on the legacy API until their mapped migrations or accepted retirement. No new dependencies, no new process-level lifecycle, no real business workload.

Proposed first public signature (native SDK types imported from `@temporalio/worker`):

```ts
export type TemporalWorkerOptions = Omit<WorkerOptions, 'connection' | 'namespace'> & {
    address: string;
    namespace: string;
    connection?: never;
};

export interface RunningTemporalWorker {
    readonly termination: Promise<void>;
    getStatus(): WorkerStatus;
    close(): Promise<void>;
}

export function startTemporalWorker(
    options: TemporalWorkerOptions,
    startupSignal?: AbortSignal,
): Promise<RunningTemporalWorker>;
```

This is the target contract for the first implementation packet, still proposed. No native connection override or implicit localhost/default namespace. Explicitly trim and validate address, namespace and task queue before any I/O. Preserve existing registration rule: exactly one nonempty workflow path or supplied workflow bundle, or at least one own enumerable function activity, or workflow plus activities; both workflow sources refused, as is no workload. Other native options pass through; no duplicate SDK concurrency/timer validation framework. Native options for other transports/Nexus-only workloads are not part of this evolution. Native TLS/metadata configuration is a future concrete composition requirement, not a new half-implemented credential surface.

**Initial plugin boundary:** a nonempty `plugins` array is refused before acquisition on the new API in TMP-01/TMP-02. Its native type is retained to make the transitional limitation explicit rather than create a separate bespoke options model. The current probe supplies no plugins. The old API continues to support the existing Agents qualification plugin. No runtime plugin registry or arbitrary hook admission. Before opening the plugin path in TMP-03, verify the exact installed standalone `@temporalio/vercel-ai-sdk@2.0.0` and its `@temporalio/plugin` dependency; the SDK tag contains an older integration under `contrib/ai-sdk`, not proof of that installed package. The accepted compatibility scope must preserve connection/namespace/task queue/limits and enter the native run synchronously, with one run delegation and awaited cleanup. If that is not true, stop the Agents migration and return the exact source contradiction to the designer; do not broaden TMP-01 or delete the legacy host. This is a migration gate, not a claim that arbitrary plugin code is safe. Plugins are trusted compiled composition, never selected by untrusted inputs.

## 3. Ownership algorithm

Use a small closure with native connection, native Worker, physical run outcome, a recorded shutdown request and memoized close. No reusable idle state, replacement generations, process signals, timers, subscriptions or background polling in this library. Test the native static factories with the built-in Node test runner and restore them per test (see [specimen review](README.md#specimen-review)). Do not add a production injection seam or public alternate authority path merely for tests.

### Acquisition

1. Validate options (including plugin exclusion and forbidden connection property) and `startupSignal.throwIfAborted()` before acquisition. Construct a fresh native options bag, excluding `address`; supply the validated namespace, queue and owned connection explicitly. Do not mutate caller options.
2. Await `NativeConnection.connect({ address })`. If it rejects, propagate; no owned connection is available to close. If abort arrived during acquisition, close the acquired connection exactly once and reject with the abort as primary, aggregating cleanup error when present.
3. Await `Worker.create` with that connection. If it rejects, attempt `connection.close()` once using the public SDK guard; preserve creation error first, followed by any distinct close failure. This does not prove all private SDK allocation was cleaned up. Do not retry acquisition internally.
4. After successful create, retain custody even if startup was aborted. Call `run()` exactly once; attach physical settlement observation immediately, and observe derived semantic `termination` rejection even before the app attaches its own observer. Plain v1.24.0 native run enters `RUNNING` synchronously. A synchronous run throw or rejected run is a failure, not proof of safe cleanup; never start it again. If native state is unexpectedly not `RUNNING` immediately after plain run invocation, fail closed, report the contract violation and do not claim readiness or successful disposal; keep custody conservative and let the process owner terminate. This path is not a workaround for delayed plugins.
5. Construct the handle. If the startup signal is already aborted, initiate the same memoized `close` before returning the handle (observe any cleanup rejection). Do not throw away the late Worker or wait for a caller to discover it. The startup signal is an acquisition-only concern, not a permanent replacement for application shutdown. The production bootstrap already sets shutdown intent and waits for role acquisition, then closes the handle; its readiness gate stays false. Because the SDK has no public disposal for INITIALIZED, run-then-drain may briefly poll. A future side-effecting role must evaluate this window before activation; no atomic cancellation claim.

### Running and closing

- `termination` represents the native lifetime with application-level classification: normal physical run resolution without our shutdown request is an unexpected termination error; rejected run is always failure; successful intentional shutdown resolves. Observe physical completion separately from semantic termination, so an unexpected-but-clean native stop can still release the connection. Preserve a failure observed before close and never retroactively convert an unexpected stop into a successful drain.
- `getStatus()` delegates to native `getStatus()`; no synthesized host state or detached status snapshot. Callers decide readiness; the health server already refuses throwing status reads. `STOPPED` alone is not evidence that finalization succeeded.
- `close()` is a non-async admission function returning one cached promise, so overlapping/repeated calls share identity and failure. If native state is `RUNNING` and no run failure/settlement was already observed, invoke `shutdown()` exactly once and record the successful request in the same synchronous call stack, before yielding to the run-promise observers. A throwing shutdown does not count as a successful request; no intervening await before native admission. If native state is already stopping/draining/stopped, do not call shutdown again and do not relabel an unrequested shutdown as intentional. Await physical run settlement. The library does not restart the Worker. If a shutdown call itself throws, fail the close, retain connection custody conservatively, and let the process owner enforce its outer deadline/termination; do not manufacture a safe result or retry shutdown.
- Close the owned connection once only after the actual run fulfills and native state is `STOPPED`. If physical run rejects or safe termination cannot be established, retain the native connection and propagate failure; do not infer safety from `FAILED`, `STOPPED` alone, or SDK reference deletion. After unexpected clean stop, release the connection but return the unexpected termination failure. If close also fails, preserve the primary failure followed by independent cleanup failure (`AggregateError` only when there are two distinct errors). A second call returns the same rejection. A library close failure must not be interpreted by a harness as permission to start another Worker.
- Application owns signal registration and outer deadlines. No `Runtime.install()` in the foundation. The existing app `Runtime.install({ shutdownSignals: [] })` remains. Preserve 17.5s grace, 28s native force, 35s outer shutdown and 45s pod termination for the probe; they are not a guarantee of quiescence. WRK-D01 owns subsequent sizing and workload-specific timeouts. Do not introduce a force timer into the library.

### Source-owned responsibilities after migration

| Owner | Owns |
| --- | --- |
| Foundation `/worker` | Native connection + one Worker lifetime, acquisition error custody, idempotent close |
| `apps/worker/src/bootstrap.ts` | Process signal, startup abort, readiness, outer deadline, observed role failure, process exit |
| `apps/worker/src/roles/temporal-probe/index.ts` | Explicit SDK registration, role config, native Runtime setup, thin `RunningRole` adapter |
| Qualification harness | Independent Client, current one-shot handle, exact queue/run identity, explicit replacement, journal and observations |
| Kubernetes | Replacement process, termination grace, resource settings |

## 4. Small construction sequence and proof discriminators

No implementation Change has been commissioned. The first proposed slice is self-contained and does not require the full consumer retirement decision. Do not delete the old API or automatically migrate the existing SDK plugins in the same step.

| Slice | Intended files and contract | Proof / stop |
| --- | --- | --- |
| TMP-01 | Add `packages/foundation/temporal-runtime/src/worker.ts`, extend package `exports` with `./worker`, add `test/unit/worker.test.mjs`, document new surface in package README. Keep root `index.ts`, `host.ts`, `client.ts`, lockfile and dependencies unchanged unless mechanical packaging evidence demands otherwise. | Build, typecheck, unit suite; exact SDK types; before-I/O refusal, native option pass-through, one-shot lifecycle, safety cases below. No new application edge; stop on incompatible installed SDK. |
| TMP-02 | Migrate `apps/worker/src/roles/temporal-probe/index.ts` and `apps/worker/test/temporal-probe.test.mjs`; update README if behavior descriptions change. Keep bootstrap `RunningRole` contract, health paths, config, timeout values, role/queue/activities/workflows, deployment unchanged. | Focused role and existing lifecycle tests; native process suite after foundation build. Late create returns acquired/closing handle to bootstrap; preserve 503 and one drain. Do not change startup-abort exit classification in this slice. |
| TMP-03 | Migrate qualification consumers independently: `packages/foundation/temporal-runtime/verification/qualification.mjs` then `packages/ai/agents/verification/qualification.mjs`; associated fakes/tests and recovery witnesses. Preserve strict namespace admission and separate Client across Worker replacement. | Actual plugin compatibility and installed manifest check gate Agents only. Preserve same workflow/run, journal intent/result ordering and no new starts after unsafe close. Stop on unresolved semantic differences, not on ordinary mechanical import drift. |
| TMP-04/05 | Retire combined host and legacy root exports only after complete tracked census and both harness migrations, then reconcile/read native evidence. | No live legacy imports. Provider-free native checks; authorized joint qualification only. No shared cluster mutation or release activation implied. |

TMP-01 required negative and positive discriminators:

- Invalid input or nonempty plugins refuse before connect; absence of caller connection and no import-time SDK acquisition. Direct `/client` closure does not import worker. Native option bag contains expected queue/namespace/connection plus unchanged SDK options, no `address` or foreign connection.
- Connect rejection does not close phantom resource; create rejection closes acquired native connection once; primary and cleanup rejection preserved in order. Abort before connect, during delayed connect, and during delayed create: only the late-create case starts a run; it initiates native shutdown and returns a memoized closing handle. No detached acquisition. Test controllable promises, not timing sleeps.
- A plain run invocation enters `RUNNING`; normal intentional drain resolves semantic termination, closes only after physical settlement, repeated close shares the promise. No shutdown after unexpected clean stop; it still releases connection, exposes failure. Native run rejection, shutdown throw and cleanup rejection never produce success. Rejection while no caller observes yet causes no unhandled rejection. Unknown quiescence retains connection. Prove actual counters/order with fakes; do not assert only mock return values.
- Preserve workflow-only, activity-only and combined registration. Keep existing client tests and old host tests passing until explicit retirement. Commands from root: `pnpm --filter @offscreen/temporal-runtime typecheck`, `pnpm --filter @offscreen/temporal-runtime test`; the latter builds then runs `test/unit/*.test.mjs`. Build/compile and focused unit checks are not a native recovery claim.
- TMP-02 native route: `pnpm --filter @offscreen/temporal-runtime build` then `pnpm --filter @offscreen/worker test:native` (disposable local Temporal server, no providers). Preserve execution, SIGKILL/replacement, physical activity retry, sampled concurrency, drain, same Run ID. Run only on authorized local environment.

## 5. Consumer census and remaining decisions

The complete recursive Git tree at the reviewed revision returned 2,343 entries (`truncated: false`); direct source inspection identified the probe role and two qualification harnesses. The connector symbol search previously returned empty results even for known symbols; the tree is a path census, not a full text grep. An exhaustive local tracked-source census is still required before legacy retirement:

```sh
git grep -n -E 'openTemporalHost|openTemporalWorkerHost|TemporalWorkerHost|WorkerStatusSnapshot|openHostWithDependencies|openWorkerHostWithDependencies|@offscreen/temporal-runtime' -- apps packages infra tools scripts
```

Include non-source package/build/config references and distinguish historical evidence/docs from executable imports. Do not treat grep exit 1 as proof if the command did not run. The old production host remains intact until every affected consumer is accounted for.

**Resolved for proposed TMP-01/TMP-02:** native one-shot lifecycle, late-create disposition, native option typing, exact shutdown ownership, conservative release, initial plugin exclusion, unchanged probe limits. **Still gated:** owner design ratification/commission and local installed version check before execution; actual standalone plugin compatibility before Agents migration; exhaustive local census before retirement; native and joint proof after construction. No claim of Ready or completed implementation. Proceed toward a focused implementation packet after owner accepts the proposal; no need to solve unrelated WRK-D01 configuration, telemetry or product workload design first.
