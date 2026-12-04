# WRK-D01 | Retirement-first Worker E1

**Infrastructure delta (owner direction 2026-12-03):** [DEV](../development-environments/README.md) uses host Web/API and Compose PostgreSQL; no Tilt/renderer or shared registry in ordinary target. [INFRA](../application-deployment/E1.md) has no Worker deployment/image; Temporal is a selected durable-execution foundation; native server and real Worker deployment activate with the first workflow. RabbitMQ retirement remains a separate proposed disposition. Legacy Worker recovery inventory remains protected until disposition. Existing minimal app boundary and test-only SDK proof unchanged; no generic Worker engine.

**Standing:** owner-selected retirement-first direction, proposed reconciliation for ratification; no Ready verdict, construction commission or live authority. Published `DenisSkulovic/offscreen-rpg` main inspected at `40dd4c6d49c17ef2221b31e429077a9dc23fca0f` on 2026-12-03, the second independent committee baseline. Local worktrees, installed SDK and runtime state unobserved. [Parent](README.md) · [construction register](../../../changes/archive/2026-12/worker-pod/REGISTER.md). Supersedes the previous native app-host and OBS slices; historical SDK evidence remains recoverable at this baseline.

**Boundary clarification (owner direction relayed 2026-12-03):** `apps/worker` is the general-purpose background-processing application boundary, not a Temporal-specific app. Future workloads may be native Temporal SDK Workers, RabbitMQ or Kafka consumers or other ordinary mechanisms, each composed natively and independently deployable where appropriate. The retirement-first E1 is unchanged (remove obsolete machinery, retain the minimal workspace, deploy no empty Worker). Do not build a universal Worker abstraction, transport framework, generic role engine or speculative integration now; the only requirement is that nothing selected here constrains the app to Temporal. The retained test-only Temporal SDK dependencies are a fixture choice, and TMP's retirement of `@offscreen/temporal-runtime` removes a wrapper, not Temporal as an option.

## 1. Selected E1 and design boundary

Retire the inherited inactive and temporal-probe production roles, custom bootstrap/state machine, diagnostics catalog, health server, role-specific schema/deadlines and all app imports of `@offscreen/temporal-runtime`. The entire TMP workspace is now selected for retirement by its owner, not for replacement by a client or Worker wrapper. There is no actual production workload. No production transport dependency, poller, health listener, startup telemetry, dummy queue, successful no-work process, role registry, or compiled fixture in the application. No Worker image build in release or dev, no Worker Deployment/Service/Tilt resource, no Worker readiness requirement. No Worker chart template or enable switch exists until a real workload is selected; do not render an unusable deployment. Preserve explicit recovery custody for already-existing resources; no live deletion or adoption by source retirement.

Keep the existing private workspace, TypeScript build and CLI entrypoint. `src/main.ts` is an executable-only file with two statements: `console.error('Worker has no compiled workload.');` and `process.exitCode = 1;`. No env parsing, imported SDK, network, timers or lifecycle. No app API or role-selection contract until a real role exists. `start` remains `node dist/main.js` and refuses deterministically even with legacy role/env inputs. `build`, `typecheck`, offline `test` remain ordinary workspace commands. Production dependency map is empty/omitted; retain config, TypeScript and Node type dev dependencies. Native test-only Temporal SDK dependencies pinned at the existing 1.24.0: activity, workflow, worker, testing. No new framework. `tsconfig.json` remains src-only. Retain the workspace for its explicit future composition boundary and fail-closed executable, not as empty scaffolding.

## 2. Physical footprint (tracked tree, not hypothetical current source)

Before (17 tracked files; Git tree at reviewed SHA):

```text
apps/worker/
  README.md
  package.json
  tsconfig.json
  src/
    main.ts
    bootstrap.ts
    diagnostics.ts
    config/env.schema.ts
    health/server.ts
    roles/temporal-probe/{index,activities,workflows}.ts
  test/
    config.test.mjs
    lifecycle.test.mjs
    temporal-probe.test.mjs
    integration/{native-history-assertion.test,native-history-helpers,native-process.test}.mjs
```

Proposed after (7 files; 4 existing skeleton files, 3 new test files):

```text
apps/worker/
  README.md                          # explain dormant workspace, no production role
  package.json                       # no prod dependencies; ordinary scripts
  tsconfig.json                      # unchanged src-only compilation
  src/main.ts                        # fixed nonzero refusal, no acquisition
  test/start.test.mjs                # offline executable refusal
  test/integration/native-drain.test.mjs # explicit native test, not app proof
  test/fixtures/workflows.ts         # one provider-free workflow, not shipped
```

Delete seven inherited production files and all six inherited test files; replace them with only the three tests/fixture paths above. No new application folders other than test fixture placement. Drop production TMP, Zod, activity/workflow/worker imports/dependencies; Temporal activity/workflow/worker retained only as dev dependencies for the small test, testing stays dev-only. Root lockfile regenerated with ordinary pnpm under exclusive shared custody; no independent lockfile edits. No DB, migrations, real capability package or shared infrastructure edits in WRK scope. Old evidence remains in history, not active guarantees.

## 3. Focused retained proof (not a production host)

Use the official SDK test style: `TestWorkflowEnvironment.createLocal()`, its `client` and `nativeConnection`, `Worker.create`, `runUntil`/`run` and SDK teardown. References: https://learn.temporal.io/tutorials/typescript/background-check/project-setup/ and https://github.com/temporalio/samples-typescript/blob/main/hello-world/src/worker.ts. These demonstrate the native approach; actual installed SDK 1.24.0 compatibility is a future source/test gate.

Select one test-only workflow with `proxyActivities` calling a single provider-free activity with a boolean hold argument. Use explicit finite activity timeout/retry (startToClose 25s, scheduleToClose 70s, maximumAttempts 2). Inline activity registration in the native test: return `Context.current().info.attempt`; for the held call, acknowledge entry via an in-process promise and wait for an explicitly released test gate. No production injection or SDK mocks. Use one disposable local server, unique workflow IDs/task queue, no external endpoint/environment fallback or paid/provider work. Use native `Worker.create` with the environment-owned connection and fixture workflowsPath, explicit one activity slot, finite native grace/force (fixture only, e.g. 10s/20s), and start one awaited/observed `run()` lifetime. First execute a normal workflow and assert result 1. Then start a second workflow; after held activity entry, request native `worker.shutdown()` once from the test, release gate, await actual run settlement; inspect the same execution's history **before** any replacement, proving linked scheduled/started/completed events and physical attempt 1 (not schedule attempt). Workflow completion of the second run is not required after polling stops. No replacement Worker, health polling, process signal harness, custom Runtime, history library, synthetic history suite, production timeout/slot assertion or five-scenario migration. Normal and negative cleanup paths must release the test gate, observe run rejection, only tear down environment after settled safe custody; do not close its borrowed native connection separately. Uncertain native settlement is failure and stays inside the owned disposable test process; use an externally bounded owner-authorized fixture execution, never report forced timeout as clean cleanup. Any indispensable native incompatibility returns to planner. The test itself does not prove process-signal behavior, late-create safety, retry recovery, saturation, pod behavior, or any business guarantee.

Offline `test/start.test.mjs`: spawn actual freshly built `dist/main.js` with default and hostile legacy role/env inputs, bounded subprocess timeout, assert exit status 1, no signal/timeout, exact static stderr and empty stdout; no raw env canary in output. Assert clean build contains only main artifact (plus declarations/maps if compiler emits them), no old compiled role/test files, source/production dependency closure has no TMP/Temporal, no old lifecycle or probe exports. Clean only owned build output; never delete peer resources. Existing build/typecheck/test script closure retained. `test:native` runs only the explicit native test, not normal build or ordinary test. Native operations are NOT RUN in this design assignment and require separate authorization; no live Temporal/Kubernetes operation.

## 4. Owner seams and integration order

| Owner | WRK offer and required counterpart closure |
| --- | --- |
| TMP-D01 | WRK alone removes `apps/worker` host imports and old fixture tests. TMP owns full package retirement, old plain qualification and consumer census. This small standalone test does not import TMP or provide a shared client/custody helper. Do not copy its old suite here. Agents/Models/verification owners decide retained capability-specific tests, preserve exact-run, admission, financial and SQL/borrower custody where applicable; their executable imports must be disposed before TMP deletion. No deletion by WRK. |
| INFRA-D01 | No Worker image target selected in release/dev or CI build graph, no required probe artifact, no Worker manifest/credentials/probes/route. Disabled chart refuses enabling without real compiled registration. Own `infra/workloads/chart/templates/worker.yaml`, `_helpers.tpl`, values/schema/profiles and renderer tests; own `infra/images/release/Dockerfile.services` worker stage and shared build/CI/verification call sites. Existing historical Worker identities only for explicit recovery. No WRK edits there. |
| DEV-D01 | Host Web/API only, no Worker image, Tilt, freshness/readiness requirement or dummy role. Own actual dev caller retirement and preserve old Worker recovery inventory where needed; no registry/slot custody in normal development. No independent shared edits. |
| OBS-D01 | Withdraw WRK-02; no Worker telemetry in E1. Remove obsolete active Worker enrollment/trace assertions only with their owners. Future real Worker uses accepted Pino/OTel and native Core OTLP, no duplicate scrape; actual trust, privacy and shutdown proof at activation. |

Observed counterpart contracts at reviewed main: TMP still selects client-only package (`729569cb`), explicitly superseded by owner's full-retirement direction; INFRA E1 (`db0fe8b8`) allows Worker source/image to exist but disables deployment and dev builds; this offer removes release build too; DEV (`96bf089f`) already excludes Worker from ordinary graph. These are offers for concurrent owners, not claimed published agreements to the new revision. Actual retirement joins must reconcile their new canonical contracts, and active shared callers must be gone before integrated source removes functionality they expect. WRK source/fixture closure may be prepared separately after ratification and commission; integrate only with compatible INFRA/DEV closure, coordinated with TMP's consumer-first package deletion. No requirement for OBS implementation or real workload before retirement. Existing resources may require distinct operator disposition; do not infer absence from manifests.

## 5. Future activation: deliberately deferred

When an actual capability needs work, it owns workflow/activity code, starter/queue contract, durable idempotency, retries, cancellation, permissions, transaction/spend and recovery semantics. App selects explicit compiled role(s), validates real inputs, uses native `NativeConnection.connect`, `Worker.create`, `Worker.run` and SDK signals/grace, then releases the actual connection and other borrowers only after safe settlement. Preserve native SIGTERM/SIGINT; no second lifecycle framework. On failed/ambiguous run settlement, no false clean drain or unsafe release; preserve primary and cleanup failure. Previously documented pinned Runtime late-create signal latch and potential brief polling remain a future activation proof/decision, not solved by disabling deployment. Reconcile native limits, actual capacity, credentials, readiness and external termination deadline; implement binding operational `/livez`, `/readyz`, `/startupz`, native OTLP alternative to scrape, privacy-safe logs and actual wire proof only then. No invented roles, adapters, metrics infrastructure, dummy probes or resource sizing in E1. Do not claim future lifecycle safety from current absence.

## 6. Defense and gate

Compared retaining the legacy probe, building the previous direct-native host for fixtures, and retirement-first. Both active-host options retain process/health/OBS/custody complexity for no real consumer. Retirement preserves native testing and the explicit app boundary with no production work, and avoids manufacturing deployment evidence. Relevant architecture laws: app composition only, native-first, no speculative abstraction/no empty scaffolding; actual activation obligations remain binding. Historical WORKER-06B/07D and prior SDK review are historical, not evidence for this revision. Source/build/native/render/live tests NOT RUN; full current tracked caller closure requires local census before construction readiness and shared integration. No owner-approved construction, branch creation, deployment, queue change, runtime operation or source mutation. The second committee baseline is verified; the revised narrower candidate requires targeted impact review and ratification before planning/commission under existing gates. Stop if retained real executable consumer or shared ownership contradicts the selected retirement.
