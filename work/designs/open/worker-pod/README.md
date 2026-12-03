# WRK-D01 | Generic worker pod

**Standing:** stub, opened 2026-12-03. Not ratified, ready or commissioned. No source change is authorized by this file.
**App:** `apps/worker` · **Entry:** main `a202807a1`.

## Selected current evolution

Owner-approved coordinator simplification: [native Worker / disabled deployment](FIRST-WORKER.md) is the current contract. Direct SDK in app, no new TMP Worker wrapper, no inactive/general/probe production role, no zero-replica parked Deployment. WRK-01 absorbs probe retirement; WRK-02 is shared OBS. Earlier status-log proposals remain history, not dispatch authority. Product activation deferred.

## Target

A finished, faceless, production-grade worker pod — not a foundation. Kubernetes configuration alone selects its role, the work sources it listens to (Temporal / RabbitMQ / Kafka-class transports, each used natively rather than hidden behind a fake common engine), and which injected logic it activates. Covers: role/profile model, logic injection contract, per-transport adapters, concurrency/backpressure, rate limits, failure and recovery (crash-after-commit, idempotency), lifecycle and graceful drain, health, observability, scaling signals, image and k8s contract.

## Out of scope

Business logic and handlers (owned by domain packages, injected). A bespoke execution engine on top of the transports. Transport adapters beyond those the first design selects.

## Inputs (raw, unratified — ChatGPT responses pasted by the owner)

- [what_does_worker_app_look_like_inside_1.md](../../../../docs/Denis_stuff_dont_delete/what_does_worker_app_look_like_inside_1.md) — worker anatomy, roles, k8s control, lifecycle.
- [what_does_worker_app_look_like_inside_2.md](../../../../docs/Denis_stuff_dont_delete/what_does_worker_app_look_like_inside_2.md) — configurable worker service, transport-extensible, logic injection, failure model, packages, roadmap (supersedes _1 where they differ, to be confirmed).
- Existing source: `apps/worker` (config schema, lifecycle, diagnostics, health server, `temporal-probe` role) and its README.

- Carried-over industry guidance: [GUIDANCE](GUIDANCE.md) (advisory, from the owner's ChatGPT notes); cross-cutting: [APP-AND-MONOREPO-GUIDANCE](../../../undertakings/open/human-ownership-renewal/APP-AND-MONOREPO-GUIDANCE.md).

- Foundation under it: [TMP-D01 Temporal runtime renewal](../temporal-runtime/README.md).

## To decide in this design

1. What `apps/worker` already realizes vs the target. 2. Role/profile configuration schema. 3. Logic-injection contract. 4. Transport adapter boundaries. 5. Concurrency, rate-limit and scaling model. 6. Failure/recovery guarantees. 7. Lifecycle and health. 8. Packages needed and what we refuse to build. 9. Proof plan.

## Status log

- 2026-12-03 — stub created. Next: inventory residuals in `apps/worker` against the target, then draft the design.
- 2026-12-03 — [source review and proposed evolution](REVIEW.md) recorded. Native probe and existing recovery proof retained. Review the [TMP-D01 candidate](../temporal-runtime/DESIGN.md) first; app-specific decisions remain open.
- 2026-12-03 — owner direction: no dummy production workload in the finished Worker. [First real Worker](FIRST-WORKER.md) refines the evolution; one real `general` composition, test-only recovery fixtures, explicit probe retirement. The actual initial package registrations and remaining app design are open.
- 2026-12-03 — [mainstream reference review](../temporal-runtime/REFERENCES.md) grounds both designs; initial configuration, native SDK metrics, health and composition defaults proposed. [OBS-D01 consumer input](../observability/FROM-WRK-D01-CHATGPT.md) records the seam.
- 2026-12-03 — [proposed construction register](../../../changes/open/worker-pod/README.md) records three slices, concrete lifecycle candidate and held telemetry/real composition decisions. Accept native OTLP as reconciliation candidate from [OBS response](FROM-OBS-D01-CHATGPT.md); `/metrics` law and collector admission require explicit reconciliation. No ratification, Ready or commission.
- 2026-12-03 — coordinator reconciliation: [final Worker refinement](FIRST-WORKER.md) replaces the bootstrap framework with one linear lifecycle, selects native OTLP subject to owner rule amendment, and separates parked probe retirement from real product activation. Construction proposals reconciled, no commission.
