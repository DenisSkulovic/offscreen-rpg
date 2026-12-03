# OBS-D01 | Web counterpart response

**Revised proposed seam, 2026-12-03, reviewed `9d0ef372`:** [E1 design](../observability/E1-DRAFT.md) supersedes previous OBS offers. Not accepted or commissioned.

Use `game-web`, native Next Node-only `instrumentation.ts` register with shared startup and Pino; no SDK in build/browser/Edge, no second provider/custom server/signal handler. E1 logs and process metrics only: `spanProcessors: []`, no other global tracer, no automatic Next spans until source privacy proven with native config. No cross-Web/API trace claim. Native error output remains local unless explicitly safe; `onRequestError` only if a real safe need. Next termination best effort, no invented awaited hook. Verify standalone, early imports, privacy and bounded termination. Host H1/H2 independent; do not add premature telemetry. Central collection requires approved app OTLP lane.
