# WRK-D01 | First real Temporal Worker: no production probe

**Standing:** Proposed scoped refinement following owner direction 2026-12-03: a functional Temporal Worker, not a dummy role or another framework. Reviewed `main` at `49ce74fce01e75aa531e80a6a8019e40c7c20f88`. Local uncommitted state unobserved. No source construction, deployment, provider spend, or whole-design ratification authorized by this document. [Parent](README.md), [review](REVIEW.md), [Temporal lifecycle](../temporal-runtime/SDK-LIFECYCLE.md). This refines the earlier review's temporary probe migration sequence.

## Target and boundaries

One application/image, one real compiled composition `general`, selected by validated `WORKER_ROLE` in keeping with binding architecture laws. The role is a composition function, not an abstraction or a transport. Temporal is the sole supported transport now. No `storyteller`, `inference`, or empty future role; no role registry, dynamic imports selected by environment, universal job API, application-level scheduler/retry machinery, worker-owned SQL, or invented domain operations. Keep existing inactive/parked behavior only as a deployment safety boundary while reconciling actual dev/release callers; it is not a second executable workload, must never report ready or acquire Temporal, and is not authorization to activate. Do not silently map missing/old roles to general. Decide whether to remove inactive after deployment census; prefer zero replicas for parked deployments when supported.

```text
Temporal Server -> explicit task queue -> native SDK Worker
                                            |
                 app: main / bootstrap / config / health / telemetry
                                            |
                 roles/general.ts: explicit registration of package exports
                                            |
                 packages: real workflows / activities / domain operations
```

Support activity-only operation directly with native `activities` options, without a fake workflow. If a real first workload requires workflow hosting too, register its deterministic workflow entrypoint or bundle explicitly. No synthetic production activity, empty Worker, arbitrary handler name, or fixture queue pretending to be product wiring. A Worker host can be proven before a domain is available, but a product-capable deployment cannot be claimed until a real compatible workload is registered and its starter targets the same queue and namespace. This is the one remaining dependency for actual activation, not a reason to invent a feature here.

## What the actual source says

| Path | Current fact / implication |
| --- | --- |
| `apps/worker/src/roles/temporal-probe/{index,activities,workflows}.ts` | `ping`/`holdProbe` and two workflows are provider-free verification only. Role uses legacy host and duplicates cleanup. Remove production role as an end-state criterion. |
| `apps/worker/src/main.ts`, `bootstrap.ts`, `config/env.schema.ts` | Direct probe import; explicit `startRole` injection; config only inactive/probe and probe-specific queue pattern. Preserve process lifecycle, extend concrete composition and replace probe-only admission coherently. |
| `apps/worker/test/integration/native-process.test.mjs` | Launches `dist/main.js` with probe role and exercises five native scenarios. Moving files alone breaks this suite. |
| `apps/worker/tsconfig.json` | Production build includes only `src/**/*.ts`, so test-only fixture entry can stay outside production dist. |
| `infra/images/release/Dockerfile.services` | Explicitly asserts `dist/roles/temporal-probe/workflows.js` exists. Replace this with actual runtime artifact check; assert no fixture artifacts in release image. |
| `infra/workloads/chart/templates/worker.yaml`, `infra/workloads/tests/worker-deployment.test.mjs` | Release currently requires probe role and probe-prefixed queue; ordinary release activation is separately refused. Change together, preserve namespace/resource admission and no implicit activation. |
| `tools/dev-environments/src/rendering/dev-slot-app-graph.mjs` | Validates probe role and queue; dev render and tests must converge, not be bypassed. |
| `packages/ai/agents/src/workflow.ts`, `packages/ai/models/src/temporal/activity-binding.ts` | Agents exports workflow execution functions, not a ready game mission composition; Models binding is explicitly fixture workflow/queue-bound and verifies execution identity. Do not remove those guards or register fixtures as product work. |

## Small intended production tree (not a file-count budget)

```text
apps/worker/src/
  main.ts
  bootstrap.ts
  config/env.schema.ts
  health/server.ts
  roles/general.ts       # only once actual package registrations exist
```

Use the existing Temporal foundation one-shot handle, preserve native SDK concurrency and cancellation, and use OBS-D01 / existing reusable logging for diagnostics, metrics and tracing; retire worker-local logger implementation only when equivalent privacy and error classification are supplied. Keep local health endpoints and signal handling native to the app. No shared application runtime engine (consistent with API-D01 counterpart inputs). Exact workload, queue names, limits, telemetry and production activation remain subject to the owning designs. Initial 4/4 slots and 17.5s/28s/35s/45s drain budgets are historical probe settings, not measured production capacity. Maintain a conservative explicit bound; do not make a generic concurrency layer.

## Retirement and proof sequence

1. TMP-01 introduces plain one-shot Worker ownership. Do not expand the production probe merely to migrate it as a long-lived feature. Use existing probe only as a transitional source consumer if necessary before its replacement; prefer migrate the test composition directly to the new API. This does not block the bounded foundation work.
2. Move the existing provider-free workflows/activities and their registration into `apps/worker/test/fixtures/` (or existing test-only source layout). A small test-only executable calls the actual production bootstrap and one-shot Worker path via its existing composition injection seam. Compile test fixtures separately if needed; no environment flag selecting test code in production, no second lifecycle implementation, no fixture import from production `src`, and no test fixture in release dist/image. Reuse the existing native process test runner; replace its child executable path and configuration, not the recovery assertions. Test-only queue/namespace isolation stays strict. Keep lifecycle tests of missing/unknown role and unready drain. Preserve ordinary test script separation from native qualification.
3. Resolve one real first workload with its package owner(s) before adding `roles/general.ts`; agree exact workflow/activity registration, queue, namespace, credentials and dependency ownership. If only activities are required, no workflow bundle. Product starter uses the same explicit contract, not dynamic handler names. No paid provider or external mutation for automated tests. No placeholder general role. If no real package registration exists yet, report host proven / product composition blocked, keep deployment parked, and finish the package dependency separately.
4. Remove production `roles/temporal-probe/`, probe-specific config branches, production artifact checks and role/queue render assumptions coherently with the selected general composition (or an explicitly parked intermediate). Inventory tracked callers using `git grep -n -E 'temporal-probe|offscreen-worker-probe|workerHoldProbe|workerProbe|holdProbe|TemporalProbeWorkerConfig|startTemporalProbeRole'` across executable source, infra, build and test paths. History and explicitly test-only references may remain. No old probe role accepted by production; no global broadening of release permission, unsafe namespace fallback, or change to foreign resources. Dev and release render must agree with the new activation contract.
5. Prove the existing five native process discriminators: basic completion, SIGKILL replacement on same Run ID, interrupted activity linked to physical retry attempt, sampled concurrency bound, graceful drain. Test-only process success proves the real bootstrap/SDK host, not final release artifact or product composition. Once real general composition exists, run provider-free real-composition integration proof (actual package registration with safe controlled dependencies) and authorized owned Kubernetes rollout/drain proof against the production artifact. If a real workload cannot be invoked safely, keep that proof NOT RUN; do not introduce a permanent verification image or role to claim it. Existing WORKER-06B/07D receipts are historical evidence only.

## Completion criterion

No dummy role or test activities/workflows in production imports, build output or image. Real general Worker is explicitly configured, registers package-owned work, runs native activity execution (and workflows only as needed), uses bounded intake, local health and readiness/admission, one signal owner, ordered drain and existing observability primitives. Dev/release source and render checks pass; native recovery evidence remains discriminating; production activation remains separately authorized. An empty role, isolated fixture success or a healthy HTTP endpoint alone is not completion. The broader WRK-D01 health/telemetry and deployment decisions are still open, not delivered by this document.
