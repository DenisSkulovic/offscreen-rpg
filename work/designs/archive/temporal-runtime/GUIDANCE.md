# TMP-D01 | Guidance carried over (Temporal)

**Standing:** advisory, from [worker note 2](../../../../docs/Denis_stuff_dont_delete/what_does_worker_app_look_like_inside_2.md) and [worker note 1](../../../../docs/Denis_stuff_dont_delete/what_does_worker_app_look_like_inside_1.md); not ratified. The assessment below was written against the repository just after the demolition and checked against the current `host.ts` on 2026-12-03; rows that source has since fixed are marked. Parent: [README](README.md).

## Assessment of `host.ts` (checked against current source 2026-12-03)

| Behavior | Assessment | Status in current source |
| --- | --- | --- |
| Uses the official Temporal SDK | Keep | Unchanged (`1.24.0`) |
| Separates client-only imports from worker imports | Keep | Unchanged (`client.ts` apart from `host.ts`) |
| Explicit connection ownership | Keep | Unchanged, with cleanup on partial-open failure |
| At most one native Worker per host | Fine as a local ownership boundary | Unchanged |
| Always acquired both native and client connections | Questionable when only execution is needed | **Resolved:** `openTemporalWorkerHost` opens the native connection only; `openTemporalHost` still opens both |
| Required exactly one workflow path or bundle | Too restrictive for activity-only workers | **Resolved:** admission now accepts `workflowsPath`, `workflowBundle` or at least one registered activity (path and bundle together still refused) |
| Custom worker generation/state machinery | Review for unnecessary duplication of SDK behavior | **Still open:** generation, stop receipts, status snapshot and quiescence tracking remain in `host.ts` |
| Namespace verification helper | Preserve legitimate environment-isolation safeguards | **Correction (reviewed `811a757af9`):** `client.ts` exports `namespaceRefusal`, checking exact name, ID and REGISTERED state. Preserve it; verify actual admission usage separately. |

Conclusion: the two restrictions that blocked the intended worker architecture are gone. What remains for the design is the generation/state machinery (does it earn its 364-line host?), the actual use of the existing namespace safeguard, whether `openTemporalHost` should keep acquiring both connections, and shutdown-timing reconciliation. Do not discard meaningful connection-cleanup safeguards.

## Temporal facts the design must respect

- Temporal gives durable execution, timers, activities and retries; it does **not** give exactly-once external side effects. Idempotency belongs to the operation owner.
- Workers poll **explicitly named task queues**, not the whole namespace. Start with one general queue; split routing as workload characteristics demand; compatible workers on a queue must support all work routed to it.
- Workflow and activity execution can be separated and routed to different workers; this is an explicit production scaling strategy. Native task slots and worker tuners (including resource-based slot suppliers) exist; use them before custom adaptive concurrency.
- Workflow bundle code must be deterministic and separate from activity implementations (database, providers, filesystem, network). Workflows cannot freely import DB clients or networking code.
- Lost activity attempts are detected through timeouts and heartbeats; retry is configured by Temporal policy; operation timeout and cancellation handle slow providers.
- Native worker shape: `Worker.create({ connection, namespace, taskQueue, workflowsPath, activities, maxConcurrentActivityTaskExecutions, shutdownGraceTime })` then `worker.run()`. Nothing exotic: the SDK supplies polling and execution machinery; do not implement it.
- A readiness probe returning 503 does not stop Temporal polling; the worker must explicitly shut the SDK worker down (order and deadlines in the [worker guidance](../worker-pod/GUIDANCE.md#lifecycle)).
- Temporal's own TypeScript samples include a monorepo layout separating frontend, API, worker, workflows and activities (`https://github.com/temporalio/samples-typescript`).
- Scaling workers: Kubernetes HPA or KEDA (Temporal task-queue scaler); not code in the app.

## Success measure for this package

A trustworthy Temporal integration: correct connection ownership, no surprising wrapper restrictions, minimal custom state machinery, and enough tests to show it stays that way.
