# 0013 | OpenTelemetry and Pino for logs, traces and metrics, with agent traces sent separately to Phoenix

- **Status:** Accepted
- **Date:** 2026-12-11
- **Scope:** Architecture
- **Decided by:** Owner

## Context

Developers and operators need to see what Web, API and Worker are doing, and what the Storyteller did in an attempt, without telemetry ever changing an outcome or leaking story text. Telemetry has to be optional: a checkout with no observability services running still starts and still logs locally.

The [first technical architecture](https://github.com/DenisSkulovic/offscreen-rpg/blob/fd4b424ac202cf0630e7d1164279fd6c08a40bf7/docs/technical/architecture.md) recommended OpenTelemetry-compatible traces with Langfuse as the AI trace destination, and its [delivery notes](https://github.com/DenisSkulovic/offscreen-rpg/blob/fd4b424ac202cf0630e7d1164279fd6c08a40bf7/docs/technical/delivery-and-validation.md) warned against a dozen mandatory monitoring containers. A later [observability architecture review](https://github.com/DenisSkulovic/offscreen-rpg/blob/a5c57ac7327ad82ea890622bfcece3802a11616f/docs/programs/observability/technical/architecture-challenge-and-decisions-v1.md) kept OpenTelemetry, Prometheus and Grafana as the operational layer and made a GenAI vendor such as Langfuse an optional integration only, because of external retention, privacy and fees.

The repository then carried its own logging package with custom span projection and exporters. [OBS-D01](https://github.com/DenisSkulovic/offscreen-rpg/blob/3f3b228d05951c823bab6bc1f717b13518e069b3/work/designs/archive/observability/E1-DRAFT.md) replaced it with one shared package on native Pino and the OpenTelemetry Node SDK, exporting over OTLP to a collector with Loki, Tempo, Prometheus and Grafana behind it, and with export off by default.

For agent trajectories, the [agent observability design](https://github.com/DenisSkulovic/offscreen-rpg/blob/7d2a7018a488046b47c1a4fd92e01eaf83f93c83/work/open/agent-observability/WRITER-QUALITY-EVALUATION.md) ran synthetic, provider-free specimens with Promptfoo, Mastra evals, Inspect AI and Arize Phoenix, and screened Langfuse, Opik, Braintrust, LangSmith and DeepEval from documentation. Phoenix showed the strongest native trace and comparison workflow and ran offline. Inspect AI remained the reserve. Langfuse's self-hosted form needs several services of its own, including ClickHouse, PostgreSQL and Redis. Agent traces go to Phoenix through a separate tracer so that they stay out of the general backends.

## Decision drivers

- **Telemetry does not change the outcome.** Export failure, outage or overflow loses telemetry and nothing else ([observability invariants](../system/observability-and-operability.md#invariants), [package invariants](../../packages/foundation/observability/REQUIREMENTS.md#invariants)).
- **No protected content in ordinary telemetry.** No story text, prompts, model output, credentials or user identifiers, with bounded vocabularies ([privacy invariants](../system/privacy-and-data-lifecycle.md#invariants)).
- **Optional activation and useful coverage.** Logs, runtime metrics, HTTP and database diagnostics, and a navigable operator view, all switched off unless configured ([telemetry](../system/observability-and-operability.md#telemetry)).
- **Agent observability.** A developer can inspect a selected Storyteller attempt, failed and held attempts included ([telemetry](../system/observability-and-operability.md#telemetry)).
- **Bounded workstation resources.** Every queue and service has a ceiling ([development group bounds](../../infra/platform/observability/dev/REQUIREMENTS.md#bounds), [Phoenix bounds](../../infra/platform/observability/phoenix/REQUIREMENTS.md#bounds)).
- **Replaceable backends.** Applications know only a standard endpoint, not a vendor. Portability.
- **Maintainability.** Native SDKs instead of application-owned telemetry machinery.

## Considered options

**One OpenTelemetry Node SDK and Pino per process, OTLP to a collector feeding Prometheus, Loki, Tempo and Grafana, plus a separate tracer sending agent metadata to Phoenix.** Standard, vendor-neutral and maintained; export is off unless configured, and failures are bounded queue loss. Agent traces have their own admission rules and store, which keeps them apart from general telemetry and gives a trajectory view built for agents. It meets every driver. The cost is two tracer providers and a group of local services with a real memory footprint.

**Keep the custom logging package with its own span projection and exporters.** Full control over every field. More machinery to own and test, non-standard interfaces and no ready backend integrations. Fails the maintainability and replaceability drivers.

**Send all telemetry, agent traces included, to an LLM observability platform such as Langfuse.** A good prompt and trace interface. It is not a general metrics and log backend. Self-hosting adds several services and much memory; the hosted form moves data off the machine, with retention, privacy and fee consequences. Fails the resource and content drivers.

**One pipeline: agent traces through the general SDK into Tempo and Grafana.** Fewer services. Grafana has no agent trajectory or comparison view, and mixing agent spans into the general pipeline makes the content rules harder to keep separate. Does worse on agent observability and content separation.

**A hosted commercial monitoring service with its own agent.** Little to operate locally. Ties the applications to a vendor, sends data off the machine and costs money. Fails replaceability and custody. The repository does not record that this option was evaluated; it is listed as the realistic mainstream alternative.

## Decision

We will instrument every Node process with one OpenTelemetry Node SDK and Pino, exporting logs, traces and metrics over OTLP to a collector, and send Storyteller agent traces through a separate, metadata-only tracer to Phoenix.

## Consequences

- Backends can change without touching application code, because applications know only the OTLP endpoint.
- Local structured logs work with every service off; central export is an opt-in per checkout.
- Two tracer providers exist in the Worker, and the agent tracer is kept out of the global registration.
- The local observability group and Phoenix take a noticeable share of workstation memory, which has to stay inside the stated ceilings.
- Several OpenTelemetry JavaScript packages are still pre-1.0, so upgrades need care.
- Phoenix annotations and its interface are mutable working analysis, not authoritative records; Story Play, Usage and Temporal stay the records.
- Inspecting real prompts and outputs of an attempt needs a further design for per-read audit and erasure before Phoenix can serve it.
- Release telemetry leaves the cluster through a Collector exporting OTLP to a backend in a separate failure domain, as the [release observability requirements](../../infra/kubernetes/platform/observability/REQUIREMENTS.md) state.

## Revisit when

- The release backend can no longer receive OTLP.
- Phoenix cannot meet the protected-inspection requirements for real attempts, such as per-read audit and erasure.
- A measured application-side telemetry overhead misses an objective set for it.
- Agent trace volume exceeds what Phoenix can hold within the workstation bounds.

## Realized in

- [Telemetry](../architecture/concepts/telemetry.md)
- [Context](../architecture/context.md)
- [Deployment](../architecture/deployment.md)
- [Development Grafana group requirements](../../infra/platform/observability/dev/REQUIREMENTS.md)
- [Development Phoenix requirements](../../infra/platform/observability/phoenix/REQUIREMENTS.md)
- [Release observability requirements](../../infra/kubernetes/platform/observability/REQUIREMENTS.md)
- [Observability package requirements](../../packages/foundation/observability/REQUIREMENTS.md)
