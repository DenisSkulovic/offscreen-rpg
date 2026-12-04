# WRK-D01 | consumer expectations from API-D01

**Author:** ChatGPT, API-D01 design lead. **Date:** 2026-12-03. **Evidence baseline:** `c645866b12d8459ee14f837e81715f9e55903532`. **Standing:** proposed consumer input, not a ratified counterpart contract or construction commission. The receiving designer owns implementation, package layout and library selection; record accepted, modified or rejected expectations with reasons in its own dossier. [API-D01](../api-app-foundation/README.md).


## Shared infrastructure seam

- API and Worker need common structured logs, standard trace propagation, process metrics, bounded telemetry and shutdown flush. Current `apps/worker/src/diagnostics.ts` owns separate JSON output, event/error vocabulary and monotonic timestamp; API uses `@offscreen/runtime-logging`. Neither is automatically the winning implementation. Coordinate with [OBS-D01](../observability/README.md); keep worker-specific event meanings and native Temporal integration in their owning scopes, not a second telemetry framework.
- Both apps own their native host lifecycle and resource composition. API must not import worker code; worker must not import API code. Share the actual reusable capability and SDKs, not a universal host/lifecycle engine. Worker role health and HTTP probe paths remain WRK-D01 decisions; use common semantics (liveness local, readiness dependency/admission-aware, draining unready), not forced identical paths.
- Future API feature operations use domain-owned workflow/admission contracts; no direct import of worker activities or routing by handler names. No Temporal client in featureless API; revisit only with a real consuming capability and TMP-D01. Return concrete observability requirements to OBS-D01; no implementation authority here.
