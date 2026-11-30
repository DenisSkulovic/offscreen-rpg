# NEXT-E1-20 | task queue

Base `62d3aeef4a0d978ec69a99bde7f927c2669bd1a3`; check actual Change branch and predecessor receipts at dispatch. PLANNER-BLOCKED H04; selected task none. Corrected candidate pending focused independent re-review. Shared path custody: acceptance lead/owner; no live task dispatched without explicit permission. Dispatch serial T01 → T02 → T03 → T04 → T05. No concurrent child builds or tests in one checkout.

## T01 | Native fixture hosts and protected focus route | Proposed task

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, 01–19 joined; Q1 source contracts. Separate live/disposable permission applies only to later acceptance.

May write: tools/api-integration/test/helpers/app-integration.ts; tools/api-integration/test/helpers/api-only-auth.ts; scripts/repo-tools/focused-integration.mjs. Must not write: other packet paths, canonical contracts, foreign resources; no unassigned runtime operation.

Read: ../QUALIFICATION-FIXTURES.md Q1; app-integration.ts::withAppIntegration; api-only-auth.ts::withApiOnlyAuth; focused-integration.mjs suite map/reset.

Algorithm: Implement exactly Q1 separate host modes, synthetic native credentials and fixture custody, old-root SHA/build preflight and explicit disposable confirmation before reset. Preserve default legacy helpers and provider-free environment; no native execution.

Test: pnpm --filter @offscreen/api-integration build (compile only, dependencies already built)

Negative: Wrong DB/old checkout or no confirmation fails before reset; fixed identity cannot bypass actual v1.

Stop: Unexpected contract or unavailable required fixture; preserve baseline and return exact evidence to planner.

Receipt: exact changed paths/source postcondition, assigned command/result or NOT RUN, drift/constraints. No broader acceptance claim.

## T02 | Real native admission and browser fixture | Proposed task

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, T01 source postcondition. Separate live/disposable permission applies only to later acceptance.

May write: tools/api-integration/test/web-e1-qualification.integration.ts. Must not write: other packet paths, canonical contracts, foreign resources; no unassigned runtime operation.

Read: ../QUALIFICATION-FIXTURES.md Q1/Q2; private-route-evidence.integration.ts::startOwnedChamber; admin-control-ssr.integration.ts::cleanupAdminRows; story-resolution.integration.ts scripted browser test; auth.integration.ts native renewal case.

Algorithm: Construct actual sequential fixture tests Q2 A–E, real row/receipt effect observations, old API and fixed identity mode Q1, native cookie effects, deterministic digest/request/response latches, actual browser and SSE. No production test hook or mock success. Cleanup only owned users/UUIDs/children.

Test: pnpm --filter @offscreen/api-integration build (compile only, no fixture invocation)

Negative: Positive matching effect/receipt exists; stale actual identity zero effect, old unmarked host refuses, same-tag renewal no loop, old completion no private effect.

Stop: Unexpected contract or unavailable required fixture; preserve baseline and return exact evidence to planner.

Receipt: exact changed paths/source postcondition, assigned command/result or NOT RUN, drift/constraints. No broader acceptance claim.

## T03 | Portable packaged artifact fixture | Proposed task

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, T02 source postcondition. Separate live/disposable permission applies only to later acceptance.

May write: infra/environments/release/web-e1-artifact-qualification.mjs; infra/environments/release/web-e1-artifact-fixture.mjs; infra/environments/release/web-e1-artifact-qualification.test.mjs. Must not write: other packet paths, canonical contracts, foreign resources; no unassigned runtime operation.

Read: ../QUALIFICATION-FIXTURES.md Q3; infra/images/release/build-web.sh/lib-build.sh; Dockerfile.web; 16 manifest guard.

Algorithm: Implement exactly Q3 owned internal network, two fixed admitted DNS aliases, native real web image boot by immutable ID, control fixture, full identity and canary/redirect/body checks, cleanup; pure injected runner/parser tests. No Docker execution.

Test: node --test infra/environments/release/web-e1-artifact-qualification.test.mjs (injected only)

Negative: Same artifact identity under two bindings; invalid profile zero upstream; no false canary scan or foreign cleanup.

Stop: Unexpected contract or unavailable required fixture; preserve baseline and return exact evidence to planner.

Receipt: exact changed paths/source postcondition, assigned command/result or NOT RUN, drift/constraints. No broader acceptance claim.

## T04 | Owned release and dev qualification route | Proposed task

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, T03 source postcondition; 18/19 native adapter ABI. Separate live/disposable permission applies only to later acceptance.

May write: infra/environments/release/web-e1-qualification.mjs; infra/environments/release/web-e1-qualification.test.mjs. Must not write: other packet paths, canonical contracts, foreign resources; no unassigned runtime operation.

Read: ../QUALIFICATION-FIXTURES.md Q4; ../INTERFACES.md G/G1; 18/19 native engine; docs/runbooks/dev-worktree-stacks.md selected status/start/stop.

Algorithm: Implement Q4 release CLI parser, read-only observe and explicit prepared-dir warm/cold modes reusing 19 engine, actual verification before injected failure, custody and complete restoration proof. Pure parser/trace tests. G05 uses existing owner operator sequence Q4, no second dev operator. No live mutation.

Test: node --test infra/environments/release/web-e1-qualification.test.mjs (injected only)

Negative: Wrong context/authorization or stale receipt refuses; no warm Service/template/replica write before barrier; unknown restore not PASS.

Stop: Unexpected contract or unavailable required fixture; preserve baseline and return exact evidence to planner.

Receipt: exact changed paths/source postcondition, assigned command/result or NOT RUN, drift/constraints. No broader acceptance claim.

## T05 | Verify joined source proof routes | Proposed task

DEPTH=PATCH · TEST. Requires: accepted packet, actual commission, T04 source postcondition. Separate live/disposable permission applies only to later acceptance.

May write: work/designs/archive/nextjs-foundation/implementation-record/2026-11-29--next-e1-20-joint-qualification/PROOF.md. Must not write: other packet paths, canonical contracts, foreign resources; no unassigned runtime operation.

Read: ../QUALIFICATION-FIXTURES.md Q5; ../JOINT-PROOF.md; actual 01–19 receipts and fixture source.

Algorithm: Record exact joined SHA and actual focused checks, complete native fixture ownership and NOT RUN boundaries. Do not run heavy/native proof; acceptance lead and owner perform only separately authorized Q1–Q4.

Test: git diff --check and receipt/assigned pure checks

Negative: Missing mandatory fixture/compile/receipt stops affected qualification; no false PASS.

Stop: Unexpected contract or unavailable required fixture; preserve baseline and return exact evidence to planner.

Receipt: exact changed paths/source postcondition, assigned command/result or NOT RUN, drift/constraints. No broader acceptance claim.

## Corrective release-engine custody (planner resolutions 2026-11-30)

Realized defects found after the archived 18/19 receipts, which stay unchanged and are not reopened. Corrective source ownership is assigned here. Dispatch order serial: T06 → T07 → T08 → T01 … T05 (T04 also owns the B4 receipt-consumption route). Same checkout, no concurrent builds/tests. No native execution, Docker/Kubernetes, install, paid call or live qualification. Tests use injected fakes only; infra/images/release tests carry `APP_RELEASE_SKIP_DOCKER=1`.

### T06 | Gateway cleanup safety (B1)

May write: infra/verification/smoke/gateway/setup.sh; infra/verification/smoke/gateway/backends.yaml; infra/verification/smoke/gateway/tests/setup.test.mjs.

Critical defect: `setup.sh --cleanup` runs `delete -f backends.yaml`, which contains Namespace/lab-edge. Remove that deletion path entirely. Under the existing shared FD9 lock perform route-list validation before either setup or cleanup effects: require a valid list with an `items` array; blank/malformed/unreadable lists are not authoritative empty inventories. Refuse attached foreign overlap or unverified ownership. Cleanup may delete only explicitly named Deployments synthetic-web and synthetic-api; Services synthetic-web, synthetic-api and absent-backend; HTTPRoute lab-edge-routes; ConfigMap synthetic-backend, all in lab-edge. Verify actual ownership of present objects before deletion (existing disposable labels and expected synthetic projection). Never delete the namespace, Gateway, CRDs, game resources or an unknown same-name resource. Label the synthetic ConfigMap during ordinary owned setup; do not adopt ambiguous historical resources. Keep absent-cluster no-op and exact-context checks. Replace the test that expects cleanup to ignore foreign routes. Assert zero deletion for unreadable, malformed, overlapping and foreign ownership; assert no manifest-based or namespace deletion, including indirect deletion through YAML.

Test: node --test infra/verification/smoke/gateway/tests/setup.test.mjs. Receipt: exact paths, command/result or NOT RUN.

### T07 | Native edge probe transport (B2)

May write: infra/environments/release/edge-transition.mjs (probe wiring and DEFAULT_PROBE_PATHS only); infra/environments/release/edge-probe.mjs (new); infra/environments/release/edge-probe.test.mjs (new); infra/environments/release/edge-transition.test.mjs; infra/environments/release/install.sh; the existing 20 qualification entrypoint (web-e1-qualification.mjs).

One reusable native probe transport for the normal installer and Q4 acceptance; no second transition engine. Fixed context `kind-offscreen-release`. Reuse the gateway smoke transport precedent: loopback-only `kubectl port-forward` to gateway-system/svc/lab-gateway-traefik port 80. Direct API and web controls forward to actual verified ready Pod identities in lab-edge on ports 3001 and 3000. The synchronous engine may invoke a bounded Node child helper owning its asynchronous kubectl forwarding child. Allocate a loopback ephemeral port via `kubectl :REMOTE_PORT`, require readiness from that exact child, perform native HTTP GET with manual redirect handling and an absolute deadline, return status and raw relevant response-header cardinality. Reject duplicate marker/protocol headers. No cookies, bearer credentials, arbitrary URL/namespace/command, external network or persistent forward. Exact fixed target/path selection, bounded output, sanitized errors. Close only the owned child in finally and verify settlement; no kill-by-name or port sweep. Missing/failed transport always refuses. Pure tests use injected command/process/HTTP seams, never real kubectl.

Correct DEFAULT_PROBE_PATHS: terminal `/api/terminal-auth/pairings/00000000-0000-4000-8000-000000000001/consent`; v1 `/api/web/v1/me`; keep the three unknown/near-prefix controls. Direct API terminal returns 401 without route marker. Direct API v1 returns 401 with exactly one protocol marker and no route marker. Actual Gateway responses require the selected route marker and, for v1, the protocol marker. A legacy direct web control may proxy to API and receive its protocol header; it must never receive the edge-route marker; do not reject a legitimate old web solely for that header. Selected new release-edge web direct API controls return 404 with neither marker and no upstream forwarding.

Test: node --test infra/environments/release/edge-probe.test.mjs infra/environments/release/edge-transition.test.mjs (APP_RELEASE_SKIP_DOCKER=1).

### T08 | Edge admission, restoration and evidence (B3)

May write: infra/environments/release/edge-transition.mjs; infra/environments/release/edge-transition.test.mjs; infra/environments/release/rollout.mjs only if a pure export is required (no behavior change); install.sh.

Before any route application validate all attached route identities and existing same-name ownership under the lock; never apply over a foreign route and then discover the conflict. Preserve reciprocal smoke exclusion. Pin expected controllerName `traefik.io/gateway-controller`, GatewayClass `lab-traefik` and the existing web listener; do not derive controller solely from the live class. Validate complete intended route match/backend/filter semantics including defaulted kind/group/weight and no unexpected traffic-affecting fields. Allow bounded controller convergence after route apply with an absolute deadline and fresh exact observations; never accept stale status or retry indefinitely. Recheck admitted route generation/UID, API endpoint identities and warm web capture immediately before switch.

Replace self-attested API image checks in buildExpected/evaluateEdgeState with actual loader receipt and rollout evidence. Reuse rollout.mjs verifyDeploymentRolloutExecution, collectAcceptedReleaseImageIds and matchesRuntimeImageDigest. Verify current Deployment/ReplicaSet/Pod ownership, main named container and EndpointSlice target UID; a Deployment annotation alone or arbitrary sidecar digest is not proof. Remove imageMatches's permissive suffix fallback on verifier error.

Cold pre-switch: prove Deployment absent, exact newly created owned Service, no web pods or ready endpoints; only then mark direct-web control NOT APPLICABLE due to verified absence; still perform actual API/edge marker probes and near-prefix negatives; never convert a connection failure into proof of absence. After switch require normal direct-web controls and actual public sign-in serving. Warm pre-switch: zero Service/template/replica mutation; preserve old web control and actual serving proof. Post-switch verify current intended template, replicas, Pod identities, public /sign-in, /healthz/ready, unauthenticated private entry behavior and the actual terminal/v1 edge barrier. Restoration receives the same original routeDocument and loader/expected identity inputs (restoreWebGeneration's buildExpected currently loses routeDocument), reconstructs verified observations of the restored generation (not a weaker barrier) and preserves exact captured projection/replicas and retained API/route union. Failure to verify restoration remains STOP.

Tests: wrong probe paths, duplicate headers, cold verified absence vs unknown/unreadable state, missing native marker, stale controller generation, wrong backend/pod digest, foreign route before effect, successful warm restoration using the actual original route document.

### B4 | API-only compatibility authority (consumed by T04)

The empty certifiedCandidateApiDigests set is not a certification mechanism. No candidate digest is certified; do not invent PASS or derive certification from a 401, an image annotation or successful compilation. For an existing release-edge web generation a changed API-only candidate requires an explicit owner-approved compatibility receipt tied to the exact candidate source SHA, immutable runtime ref and loader digest, actual native G02 PASS evidence and artifact provenance, stored in the existing owner-private qualification selection/receipt custody (no new database/service). Validate exact receipt identity against the selected loader input; absent, stale or mismatched evidence refuses before API replacement. T04 constructs this consumption route (web-e1-qualification.mjs/test, edge-transition.mjs consumption seam). No receipt is issued during source construction; until separately authorized native qualification supplies evidence, changed API-only replacement under a serving release-edge web stays unavailable and must not be bypassed by adding web to the selection. Web-only selection observes the actual existing API through the same native transport and verified generation and never implicitly installs API. Preserve legacy warm transition and explicit cold admission.

### External ownership (C)

tools/dev-environments/test/dev-slot-startup.test.mjs two failures come from the installSlotImageFakes fixture (fake kind exits zero with no node inventory; verify-warm-aliases.mjs requires exact profile node names, labels and image identities). Owner: DER-E1-04 custody. Do not weaken production node checks or edit the shared DER fixture here. 16 Docker custody incident recorded in JOINT-PROOF; offline reruns of pod-bind-smoke.test.mjs use `APP_RELEASE_SKIP_DOCKER=1`; no Docker inspection/prune/deletion without explicit owner permission.
