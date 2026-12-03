# WRK-D01 | Generic worker pod

**Standing:** owner-selected retirement-first direction, proposed reconciliation, 2026-12-03. No ratification of the revised candidate, Ready verdict or construction commission. Published main reviewed at `40dd4c6d49c17ef2221b31e429077a9dc23fca0f`. Local state unobserved.

**Boundary clarification (owner direction relayed 2026-12-03):** `apps/worker` is the general-purpose background-processing application boundary, not a Temporal-specific app. Future workloads may be native Temporal SDK Workers, RabbitMQ or Kafka consumers or other ordinary mechanisms, each composed natively and independently deployable where appropriate. The retirement-first E1 is unchanged (remove obsolete machinery, retain the minimal workspace, deploy no empty Worker). Do not build a universal Worker abstraction, transport framework, generic role engine or speculative integration now; the only requirement is that nothing selected here constrains the app to Temporal. The retained test-only Temporal SDK dependencies are a fixture choice, and TMP's retirement of `@offscreen/temporal-runtime` removes a wrapper, not Temporal as an option.

## Selected current evolution

[Retirement-first Worker E1](FIRST-WORKER.md) is the governing proposed evolution. Remove inherited production probe, lifecycle/config/health/diagnostics and TMP dependency. Retain a fail-closed minimal app skeleton and a separate small native SDK test fixture. No Worker image/deployment/dev readiness or telemetry until actual workload activation. TMP selects full unused package retirement; INFRA and DEV own shared render/build/tooling closure. [Construction register](../../../changes/open/worker-pod/README.md) selects one proposed retirement Change, not a dispatch packet.

## Long-term target (not E1)

A generic faceless app composing explicit package-owned real workflows/activities, bounded native intake and ordered drain, validated credentials/configuration, operational HTTP and native observability. No universal transport framework, product logic or speculative abstractions. Binding [architecture laws](../../../../.agents/rules/architecture-boundaries.md) apply on activation. No first workload selected.

## Evidence and continuity

[REVIEW](REVIEW.md), [GUIDANCE](GUIDANCE.md), [OBS counterpart](FROM-OBS-D01-CHATGPT.md), [TMP](../temporal-runtime/README.md), [INFRA](../application-deployment/E1.md) and [DEV](../development-environments/README.md). Earlier host, parked-model, role, telemetry and qualification proposals are historical and superseded on E1 scope; recover prior text at reviewed baseline. The source tree remains unchanged until separately commissioned. Focused review/ratification and cross-owner source closure precede construction readiness. All behavioral/native/render/live checks NOT RUN for this design.
