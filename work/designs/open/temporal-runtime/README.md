# TMP-D01 | Temporal runtime renewal

**Standing:** proposed design candidate, opened 2026-12-03. See [DESIGN](DESIGN.md). Not ratified, Ready or commissioned; no source change is authorized. **Existing package:** `packages/foundation/temporal-runtime` (`@offscreen/temporal-runtime`; ~466 lines in `src/` — `client.ts` 100, `host.ts` 364 — plus unit and native integration tests and a `verification/` folder; counted 2026-12-03). **Kind:** review, then simplify or redesign only what the review justifies. The owner wants this package properly designed; it is the foundation the [worker](../worker-pod/README.md) and [agents](../agents/README.md) stand on. Not a demolish-by-default: the source notes say keep the legitimate connection-cleanup and namespace safeguards.

## Target

A small, trustworthy integration with the official Temporal TypeScript SDK (`1.24.0` at entry): client connection for starters (API, web-triggered flows) and worker hosting for execution roles, with correct connection ownership. It centralizes only genuine reusable connection, configuration and lifecycle concerns; it does not reimplement what the SDK already guarantees and does not become a job-execution framework.

## Boundaries and known coupling

- **Consumers (manifests):** `apps/worker`, `packages/ai/agents`. Depends on `@offscreen/config`; SDK packages `@temporalio/client`, `worker`, `activity`, `workflow`.
- Domain packages define workflows and activities; this package never owns business logic. The worker app registers them ([WRK-D01](../worker-pod/README.md)); Agents needs a workflow-safe boundary ([AGT-D01](../agents/README.md)).
- Exact import split between client-only and worker-only code must stay (browser/API must not pull in the native worker).

## Method

1. Inventory what `host.ts` and `client.ts` do, line by line, against what the native SDK already provides (keep / simplify / remove, with evidence).
2. Test the specific concerns in [GUIDANCE](GUIDANCE.md) against the code.
3. Redesign small and readable; migrate the two consumers; retire old surface only in a separately authorized step.

## Existing material (inputs, not blueprints)

- Source and tests under `packages/foundation/temporal-runtime/` and its [README](../../../../packages/foundation/temporal-runtime/README.md).
- Carried-over advisory guidance: [GUIDANCE](GUIDANCE.md); worker context in [worker guidance](../worker-pod/GUIDANCE.md); cross-cutting [APP-AND-MONOREPO-GUIDANCE](../../../undertakings/open/human-ownership-renewal/APP-AND-MONOREPO-GUIDANCE.md).
- Pre-demolition dossiers recoverable at `8e337b2eeac313f990cd15f4e53374b700c7523d` (historical input only).

## To decide in this design

1. Keep one package or split client from worker hosting. 2. Whether to own a host wrapper at all, or expose only config/connection helpers. 3. Keep activity-only, workflow-only and combined workers supported (currently so). 4. Connection ownership and cleanup. 5. Namespace/environment safeguards worth keeping. 6. Shutdown settings reconciled with Kubernetes grace (see worker guidance). 7. Test and verification approach (native vs fakes; provider-free). 8. Task-queue naming and routing conventions.

## Status log

- 2026-12-03 — stub created; review items taken from worker note 2 and checked against current `host.ts` (activity-only and worker-only hosting already fixed; generation machinery and namespace safeguard open).
- 2026-12-03 — proposed [one-shot Worker ownership](DESIGN.md) after source/consumer review at `811a757af9a96dd31d7e787436a4ad3643c728b4`. Namespace helper confirmed; verification replacement retained via separate Client and fresh Worker. Pinned SDK and exhaustive census remain before construction.
- 2026-12-03 — [pinned SDK lifecycle and first evolution](SDK-LIFECYCLE.md) resolves the plain native Worker proposal at `0eac6c0da3dae9d62785922c24ef07b1ca23bf28`; initial plugin exclusion, later Agents compatibility gate, exact installed-version check and retirement census remain. Proposed, not ratified or commissioned.
- 2026-12-03 — [mainstream implementation reference review](REFERENCES.md) compares public source and records native-first simplicity criteria, coordinated with WRK-D01; no implementation commission.
- 2026-12-03 — [concrete plain-Worker specimen](specimens/worker.ts), 142 lines at review, proposed for TMP-01. See the [specimen review](#specimen-review) below. No production source changed.

## Specimen review

The proposed first evolution is now executable-looking TypeScript rather than another architecture layer. [worker.ts](specimens/worker.ts) is design material, outside the production package and its build. Copy/adapt it only through a commissioned implementation Change. It uses `NativeConnection.connect`, `Worker.create`, `run`, `shutdown`, `getState`, `getStatus` and connection `close` directly. No class, custom state enum, dependency container, restart loop, SDK facade, generic scheduler, or new dependency. The public surface is one start function and one handle; the two type declarations use native SDK types. The existing 100-line `client.ts` remains unchanged initially. When the 364-line `host.ts` is retired, the projected final production size is roughly 245 lines including curated exports, versus approximately 466 today. Temporary coexistence is not the final architecture. Line count is an estimate, not a safety budget.

**Alternative considered:** put the native sequence directly in each app/harness (smallest for one caller). It becomes less attractive here because the app bootstrap, Temporal qualification and Agents qualification need the same acquisition/drain/cleanup invariants. Choose one small one-shot owner for those concrete consumers. If later migration shows there is no shared need, delete the helper rather than generalize it. Reference implementations and reasons not to copy their additional infrastructure are in [REFERENCES](REFERENCES.md); the v1.24.0 source and failure obligations are in [SDK-LIFECYCLE](SDK-LIFECYCLE.md). Knowledge consulted: architecture-decision-space, ownership/cohesion/change coupling; compare direct SDK calls, current combined/restartable host, and a narrow shared ownership function. A second runtime engine has no distinct responsibility.

**Test seam:** use the built-in Node test runner to temporarily mock the SDK static factories `NativeConnection.connect` and `Worker.create`, restore them per test, and run tests that mutate them sequentially in their own test file. The existing `test/unit/client.test.mjs` already instruments `Connection.lazy`. Do not export a dependency-injection interface from `./worker` merely to enable unit tests. Use the actual installed SDK module when constructing the production tests, then run separate native proof.

**Specimen experiment (not a repository build):** reviewed main `35509d7a91c03c3b8b622f469e18ab8dcdc9ea87`. The exact specimen SHA-256 is `21e5f98c12e24914008bf2bd233720375dfdbb19d83b0b0aa8c5d959c71aba38`. In a disposable local directory, strict TypeScript 5.8.3 compiled against hand-authored minimal SDK declaration doubles; Node 22.16.0 ran 17 controlled factory/Worker double tests, all PASS. They covered before-I/O refusal, explicit native option propagation, activity-only/workflow-only/combined registrations, normal drain order and shared close, abort before/during connection and late create, connect/create failure, primary+cleanup error retention, unexpected clean termination, run rejection and synchronous throw, invalid run state, shutdown failure, false quiescence, connection close failure and rejection observation. Those ad hoc test scripts are not production tests and are not added to the repository. No actual SDK package, real server, installed repo compiler, Prettier, app build, Kubernetes or provider was run. Existing source and tests remain intact; actual SDK compile and discriminating production test suite remain required. If native `run()` does not enter RUNNING synchronously, reject startup, retain custody and observe its promise; do not claim clean disposal or readiness. The late-create polling window remains explicit and requires workload-owner review before activation.

**Next decision:** accept or revise this bounded native-first design, not all of WRK-D01 or the entire retirement migration. The [proposed construction register](../../../changes/open/temporal-runtime/README.md) now records TMP-01 as a bounded additive E1, TMP-02 held on actual timed-out Client borrower/late-ack settlement, TMP-03 held on actual Agents plugin/consumer reconciliation, and TMP-04 gated on both migrated consumers and census. Installed SDK 1.24.0 and actual Node/TypeScript checks remain prerequisites. Keep legacy APIs until safe retirement. Owner will reconcile all designs before construction; no ratification, Ready status, construction or live permission inferred from this planning.

2026-12-03 cross-design refinement: TMP-01 remains the existing plain native specimen; process signals, native Runtime.install, health and OBS belong in the app, not this package. WRK-03 removes the production probe even when no product role is available; accepted parked retirement plus actual executable census, not product activation, is sufficient for the Worker side of TMP-04. See [final Worker refinement](../worker-pod/FIRST-WORKER.md). No change to held qualification/plugin gates.
