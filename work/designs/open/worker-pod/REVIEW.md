# WRK-D01 | Current worker and intended evolution

**Standing:** Source review and proposed direction, not ratified or commissioned. Initial worker review at `582a3e5be0b87bb0ada113e5cbea12ef890d745e`, Temporal follow-up at `811a757af9a96dd31d7e787436a4ad3643c728b4` (remote main, 2026-12-03). Local dirty paths unobserved. Parent [dossier](README.md), binding [architecture laws](../../../../.agents/rules/architecture-boundaries.md), detailed [guidance](GUIDANCE.md).

## Outcome

One deployable, generic worker application and image. Explicit compiled role composition selected by Kubernetes configuration; native SDK hosting, bounded intake, ordered lifecycle, observability and deployment resource contract. Workflows, activities and business operations belong to packages; no product state or SQL in the app. A role is not a security boundary: configure separate credentials and network permissions per deployment. Start with Temporal only; add transports or specialized roles only for a real workload. No universal queue/worker framework.

## Present source and evidence

```text
apps/worker/src/
  main.ts
  bootstrap.ts
  diagnostics.ts
  config/env.schema.ts
  health/server.ts
  roles/temporal-probe/{index,activities,workflows}.ts
```

Two roles: `inactive` (default, no polling) and `temporal-probe` (real provider-free native Worker). Zod validation, SIGTERM/SIGINT, explicit queue/namespace/address, operational HTTP, outer deadlines 90s/35s, fixed 4 activity and 4 workflow-task slots. Native worker-only connection via Temporal foundation. App readiness is currently local `RUNNING`, not evidence of remote polling. `game-worker` release qualification and development render exist; chart currently restricts role and queue to probe, resource requests 100m/256Mi, limit 768Mi, termination grace 45s. No real business workload. No application metrics/tracing. Existing `@offscreen/runtime-logging` is Pino-backed; its README explicitly lists worker diagnostics migration as remaining work.

Historical [WORKER-06B](../../../sessions/entries/2026-12-03/worker--activity-recovery-bounded-execution--WORKER-06B.md) records 45 unit tests and 11 native-suite tests, including same-Run-ID interrupted activity retry and sampled saturation. [WORKER-07D](../../../sessions/entries/2026-12-03/worker--native-k8s-qualification--WORKER-07D.md) records provider-free execution and scale-to-zero/drain/replacement on Kind. Neither proves domain-side effects, failover, memory sizing or production activation. No tests rerun in this review. Keep these bones and proof discriminators.

## Proposed evolution sequence

| Step | Goal |
| --- | --- |
| 1 | Review and simplify Temporal foundation ([TMP-D01 candidate](../temporal-runtime/DESIGN.md)). |
| 2 | Establish one real `general` composition with actual package registrations; remove production probe role and move test workloads outside production. See [first real Worker](FIRST-WORKER.md). Do not add an empty role or activate without a real workload. |
| 3 | Resolve startup cancellation, ordered drain, deadlines and dependency custody, including known native create race. One process signal owner. |
| 4 | Adopt existing structured logging and native SDK/runtime metrics/tracing; define bounded cardinality, health semantics and remote-dependency policy. Liveness does not depend on remote services. |
| 5 | Reconcile health paths (`/startup`, `/live`, `/ready` today versus binding `*z` names), resource/replica config and Kubernetes deployment contract together. Preserve current dev/release permission and recovery identities; no automatic activation. |
| 6 | Prove complete host with provider-free workloads, normal and negative lifecycle, native recovery, bounded concurrency and owned Kubernetes proof when authorized. |

The real initial general workload, queue names, limits, telemetry implementation and deployment options remain decisions for the worker design; they are not hardcoded here. Default to conservative fixed concurrency; upstream holds excess tasks. Business retry meaning, rate limits/spend, duplicate effects and transactions remain package-owned. No RabbitMQ/Kafka support, autoscaler code, or worker-owned state in this evolution.

## Why Temporal first

`apps/worker` only starts one Worker and closes it. The foundation also has restartable generations used by verification harnesses, not by the production role. A smaller one-shot foundation will remove duplicated complexity before WRK-D01 extends the app. Preserve the harnesses' independent Client and same-run replacement evidence. The foundation review does not itself settle app health, telemetry, role or deployment design.
