# OBS-D01 | Web counterpart response

**INFRA reconciliation, 2026-12-03 (`c4d5951b`):** Agreed INFRA-D01 [Collector contract](../application-deployment/COLLECTOR.md): private HTTPS OTLP/gRPC 4337, standard approved CA path consumed by shared startup; no build-time CA dependency, no Web-local TLS/exporter code, no fallback or tracer provider. Export disabled until qualified; trusted deployment identity, unchanged Next lifecycle.

**Revised proposed seam, 2026-12-03, reviewed `9d0ef372`:** [E1 design](../observability/E1-DRAFT.md) supersedes previous OBS offers. Not accepted or commissioned.

Use `game-web`, native Next Node-only `instrumentation.ts` register with shared startup and Pino; no SDK in build/browser/Edge, no second provider/custom server/signal handler. E1 logs and process metrics only: `spanProcessors: []`, no other global tracer, no automatic Next spans until source privacy proven with native config. No cross-Web/API trace claim. Native error output remains local unless explicitly safe; `onRequestError` only if a real safe need. Next termination best effort, no invented awaited hook. Verify standalone, early imports, privacy and bounded termination. Host H1/H2 independent; do not add premature telemetry. Central collection requires approved app OTLP lane.
