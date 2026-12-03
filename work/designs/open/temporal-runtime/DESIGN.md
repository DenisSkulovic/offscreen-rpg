# TMP-D01 | One-shot Temporal Worker ownership

**Standing:** Proposed architecture, not ratified, Ready or commissioned. Reviewed remote `main` at `811a757af9a96dd31d7e787436a4ad3643c728b4` on 2026-12-03. No implementation or live operation authorized. Parent [dossier](README.md); downstream [WRK-D01](../worker-pod/README.md) and [AGT-D01](../agents/README.md).

## 1. Outcome and non-goals

Keep one small Node-only `@offscreen/temporal-runtime` workspace. It provides explicit connection ownership and a one-shot Worker lifetime using the pinned official Temporal TypeScript SDK (1.24.0). The API and other starters need a Client; the worker needs a NativeConnection and Worker; a process that actually needs both acquires them independently. Temporal owns polling, task distribution, workflow durability, native execution limits, retries and cancellation. The application owns process signals, readiness policy, deadlines, composition and process exit. Domain packages own deterministic workflows, activity behavior, operation identity, transactional admission, provider spending and idempotency.

No new dependencies, workspace, business code, scheduler, job envelope, retry engine, restart loop, registry, queue naming framework, or RabbitMQ/Kafka integration. No change to production activation, workflow histories, namespace/queue identities, existing spending or data safeguards. A Worker replacement in verification is not a production feature.

## 2. Source reality and motivation

| Owner at reviewed revision | Relevant behavior |
| --- | --- |
| `packages/foundation/temporal-runtime/src/client.ts` | `createClientConnection` uses lazy connection, shares one connect promise, memoizes close, rejects connect after close. `namespaceRefusal` checks exact name/ID/REGISTERED state. Callers must settle acquisition and borrowers before close. |
| `packages/foundation/temporal-runtime/src/host.ts` | `openTemporalWorkerHost` acquires native only; `openTemporalHost` acquires native and Client. Host owns seven states, restartable generation, stop/close receipts, status snapshots, partial acquisition and unsafe-quiescence safeguards. |
| `apps/worker/src/roles/temporal-probe/index.ts` | One native connection/Worker per process; no call to stop and restart. `Runtime.install({shutdownSignals: []})`, fixed activity/workflow concurrency 4, explicit probe queue; duplicated cleanup/cancellation handling. |
| `apps/worker/src/bootstrap.ts` | Owns SIGTERM/SIGINT, deadline, readiness and exit; waits for startup settlement before role close. Observes unexpected role termination. |
| `packages/foundation/temporal-runtime/verification/qualification.mjs` | Combined host and Client; stop/start same task queue with fresh Worker generation; exact Workflow Run ID, custody journal and namespace admission. |
| `packages/ai/agents/verification/qualification.mjs` and `qualification-recovery.mjs` | Combined host and Client; intentional replacement with independent observations, SDK plugins and exact Run ID; fixture activities and histories. |
| `test/unit/host.test.mjs` (Temporal package) | Extensive tests of both actual safety guarantees and deliberately restartable API semantics. |
| `apps/worker/test/temporal-probe.test.mjs`, `test/integration/native-process.test.mjs` | Role composition, cancellation, provider-free native replacement, interrupted activity retry, sampled saturation and drain. |

The production app has no need for a restartable idle host. The plain and Agents qualification consumers genuinely need replacement, but can keep a separately owned Client and create a fresh one-shot Worker each time. The additional typed-inference fixture is mapped in TMP-04 and requires its owner to settle survival or retirement. This removes a test-driven requirement from the production abstraction without throwing away the tests or their evidence. Repository code search returned empty results even for known symbols; these are directly inspected consumers, not an exhaustive grep. An exhaustive local tracked-source census is mandatory before old exports are removed.

The package's README points to a removed technical document (`docs/technical/platform/execution-and-delivery.md`, 404 at this revision). Reconcile that link and package documentation during implementation; do not silently revive historical authority.

## 3. Shape and public contracts (proposed)

```text
packages/foundation/temporal-runtime/
  src/
    index.ts       # curated client-safe root; no native Worker imports
    client.ts      # existing client contract (unchanged for first evolution)
    worker.ts      # new one-shot Worker ownership
  test/
  verification/
  package.json
  README.md
```

Keep `./client` and add `./worker` with proper compiled type and runtime exports. During migration, the existing root and `host.ts` remain compatible. After all consumers are migrated and census passes, retire `host.ts` and legacy root exports; keep `index.ts` as an explicit named re-export of the client public API, consistent with the binding package shape. Client-only entrypoints must not load `@temporalio/worker`, even transitively. Neither Node entrypoint is Workflow-sandbox or browser-safe. No unnecessary folders or separate packages. The 142-line plain Worker specimen plus existing Client and curated exports projects roughly 245 production lines after retirement, not a size budget.

The proposed worker call is:

```ts
const handle = await startTemporalWorker({
    address, namespace, taskQueue,
    workflowsPath, activities,
    maxConcurrentActivityTaskExecutions: 4,
    maxConcurrentWorkflowTaskExecutions: 4,
    shutdownGraceTime: 17500,
    shutdownForceTime: 28000,
}, startupSignal);
```

`startTemporalWorker(options, startupSignal?)` owns one acquisition and one Worker run. Options expose native Worker options except the externally supplied `connection` and any other connection ownership override; require explicit nonempty address, namespace and task queue. Prefer native option types rather than a second configuration language; retain native interceptors, workflow path or bundle, and activity-only, workflow-only and combined registration. Refuse nonempty plugins in TMP-01 as specified by SDK-LIFECYCLE; only reopen for a verified surviving consumer. Refuse ambiguous/no workload and caller-owned connection before acquiring resources, preserving current admission semantics. Do not silently use the SDK default namespace or queue. Exact type derivation and SDK option restrictions are pre-construction checks against installed 1.24.0.

Handle: `termination: Promise<void>`, `getStatus()` (native WorkerStatus, not a second application state machine), `close(): Promise<void>`. No raw mutable Worker or connection handle, `startWorker`, `stopWorker`, restart, generation counter or role logic on this handle. `close` is one shared operation. No `Runtime.install`, process signals or process exit in this library; one app/harness owns SDK Runtime initialization. Preserve existing `createClientConnection` contract initially, including lazy acquisition and caller's borrower-settlement duty. Qualification Client options must have an explicit connect timeout chosen from the existing suite budget rather than silently introducing an infinite wait.

## 4. Lifecycle and guarantees

```text
validate -> connect -> create -> run -> observe termination
                                |          |
                                +-> native shutdown -> await settlement
                                               -> close owned connection if safe
```

- Validate before acquisition. Check startup abort before connect and after acquisition; if aborted before Worker creation, do not create or poll and close the acquired connection. No detached Promise.race that drops a late acquired resource.
- If native Worker creation fails, close the acquired connection where safe; preserve primary and cleanup failures (primary first). If abort occurs while Worker creation is pending, retain custody of the late Worker. Use the supported native disposal path; if run-then-drain is the only supported path, explicitly record that brief polling may occur. Do not enter application serving state after shutdown intent. Exact pinned SDK disposal/cancellation behavior must be established before construction; do not invent an abortable SDK call.
- Start `run()` exactly once; observe its settlement immediately, including unexpected rejection, without unhandled rejections. `termination` rejects for unexpected normal exit or failure, resolves only for successful intentional drain. The application, not this library, decides process exit/replacement. A close after already-settled normal run must not invoke shutdown in an invalid native state.
- On normal `close`, publish shutdown intent synchronously, invoke native shutdown once when legal, wait for run settlement, then close the connection. Memoize success or failure; overlapping calls share the result. No second stop engine, no custom retry policy. Preserve the existing conservative unsafe-quiescence protection on run/shutdown failure: do not release native connection unless quiescence/release is established. If uncertain, fail and leave process termination to the app; do not claim clean drain. SDK cleanup rejection must be visible.
- On `close` after startup or runtime failure, preserve the primary failure and independently relevant cleanup errors without reporting the same Error instance twice. Do not mark cleanup successful merely because the connection cannot be safely released. Never close business dependencies before their borrowers stop; those dependencies are not owned by this package.
- No health state, timers, Kubernetes probes, resource tuning or global rate limits in the foundation. The existing app deadline is the outer bound for pending acquisitions and drain. Current probe settings are 17.5s grace / 28s force (half / 80% of 35s) with 45s Kubernetes termination grace; keep them unchanged in the migration. The earlier 20s grace was illustrative, not selected. WRK-D01 owns later tuning and deadline coherence.
- Namespace helper is real, not missing. Preserve `namespaceRefusal`; retain qualification endpoint name, exact ID, retention and current runner admission checks. Do not replace these with a string prefix. Application namespace/credential policy and future production ID verification belong to the relevant deployment and client/worker composition design, not an implicit extra client connection in every Worker. This proposal introduces no new live namespace admission or provisioner.

Official SDK reference: https://typescript.temporal.io/api/namespaces/worker (native create/run/shutdown and native state); https://nodejs.temporal.io/api/classes/worker.NativeConnection (connection ownership). The first review used current documentation. The subsequent [pinned SDK lifecycle refinement](SDK-LIFECYCLE.md) retrieves exact v1.24.0 source and specifies the first plain-Worker evolution, including late-create disposal, failure classification, conservative release and initial plugin exclusion. That supplement refines this proposal where they differ. Verify installed package and exact plugin compatibility at their respective construction gates. The existing startup race is not claimed fixed.

## 5. Migration sequence (proposed, not execution packets)

| Step | Affected owners | Preserve / establish |
| --- | --- | --- |
| TMP-01 | `src/worker.ts`, package exports, focused unit tests | Introduce one-shot API alongside legacy root; validate and compile with pinned SDK; negative lifecycle and option tests. |
| WRK-01 / WRK-03 | Worker app and test fixtures | Adopt one-shot handle, simplify lifecycle and remove production probe even with no product workload. Accepted parked host suffices; product activation and OBS are not retirement prerequisites. |
| TMP-02 | Plain Temporal qualification | Independent Client and fresh Worker per replacement; settle borrowers and late acknowledgments before closing Client. Preserve exact run, namespace and custody checks. |
| TMP-03 | Agents qualification | Migrate only if it survives AGT-D01; exact plugin compatibility and borrower settlement required. |
| TMP-04 | Legacy host, root exports and obsolete tests | Held until plain/Agents/Worker consumers and surviving inference fixture are migrated or explicitly retired, and executable census passes. Preserve discriminating safety tests. |
| Design acceptance | Existing verification commands | Provider-free focused and native recovery proof; separate permission for live resources. No extra Change solely for proof paperwork. |

Each step should be a bounded, independently safe change where possible. If an intermediate API would be unsafe or untestable alone, combine the affected atomic slice rather than multiplying interfaces. Do not let a coding agent choose the lifecycle algorithm or rewrite the harnesses from scratch. Actual implementation packets follow source/SDK verification and accepted architecture.

## 6. Proof obligations

- Unit: invalid address/namespace/queue or registration rejected before acquisition; client-only and worker-only load closures; native permitted options unchanged (nonempty plugins refused in TMP-01); workflow-only/activity-only/combined accepted. No import-time connection or Runtime install. Acquisition failure; Worker.create failure plus cleanup failure; abort before/during connection and create; one run; unexpected early success and rejection; close overlap; safe normal close order; unsafe run/shutdown failure; no unhandled rejection. Keep client lazy/connect/close/namespace tests.
- App: existing `pnpm --filter @offscreen/worker typecheck`, `build`, `test`; `pnpm --filter @offscreen/temporal-runtime test`; client fixture `pnpm --filter @offscreen/temporal-runtime test:integration:client-native`; Agents build/typecheck/test as affected. Exact commands and fixture wiring belong in implementation packet. Test replacement's independent Client and same run identity, not merely a fresh workflow completing.
- Disposable native process: existing `pnpm --filter @offscreen/worker test:native` after foundation build. Preserve provider-free completion, SIGKILL/replacement, linked physical retry attempt, sampled concurrency, graceful drain, same Run ID. Historical WORKER-06B 45 unit and 11 native-suite tests and WORKER-07D Kubernetes scenarios are historical evidence, not proof of new source.
- Existing joint qualification runner retains its strict namespace and resource-admission contract; test harness wiring and all affected offline fakes before any authorized native qualification. No provider calls; no shared cluster, protected resource or deployment permission implied. Fail closed if qualification prerequisites are absent. Preserve current evidence/history and record actual results separately.
- Retirement gate: local `git grep -n -E 'openTemporalHost|openTemporalWorkerHost|TemporalWorkerHost|WorkerStatusSnapshot|openHostWithDependencies|openWorkerHostWithDependencies'` across tracked executable source, tests, manifests, scripts, infra and docs; distinguish historical references from live imports. Verify build closure and module graph. No root Worker import or remaining executable legacy use at retirement.

## 7. Decisions still needed before construction

1. Confirm this proposed architecture with the owner (evolutionary, not a new durable authority model).
2. [Pinned SDK lifecycle](SDK-LIFECYCLE.md) now records exact upstream 1.24.0 evidence and the proposed plain-Worker public type, late-create and shutdown algorithm. Verify installed code/types before construction; gate the Agents plugin migration separately on its actual 2.0.0 integration.
3. Perform exhaustive local consumer census and source-map the fixture migration, including any inherited graph/build defects. Keep the legacy surface only until every surviving executable consumer is migrated or explicitly retired and the retirement census passes; see the additional inference fixture in TMP-04. Resolve any incompatible consumers before their slice.
4. Prepare the small implementation packet and proof discriminators. Do not confuse documentation publication with ratification, Ready, commission or new native proof.
