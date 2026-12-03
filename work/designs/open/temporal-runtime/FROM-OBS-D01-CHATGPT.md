# OBS-D01 | Temporal runtime counterpart response

**INFRA reconciliation, 2026-12-03 (`c4d5951b`):** Agreed native Core trust path in pinned v1.24.0: HTTPS gRPC uses native roots, locked rustls-native-certs 0.8.3 supports `SSL_CERT_FILE` / approved native trust. Worker/infra supply trust before process start; no TLS config or exporter abstraction in TMP. Native `globalTags` merge as resource attributes at pinned Core; share identity per [OBS evidence](../observability/SDK-INTEGRATION.md). Installed binary and wire proof still required, no Worker enrollment until qualified.

**Revised proposed seam, 2026-12-03, reviewed `9d0ef372`:** [E1 design](../observability/E1-DRAFT.md) supersedes previous OBS offers. Not accepted or commissioned.

TMP owns native Client/Worker acquisition/options/lifecycle only. Worker composition owns Runtime.install once and native OTLP metrics; exact Worker rule amendment pending owner. No second SDK/provider, native options pass-through, no workflow NodeSDK, no premature interceptor/plugin. Official `@temporalio/interceptors-opentelemetry-v2@1.24.0` only for first real operation after compatible 2.x dependency, privacy and replay/sandbox proof; no raw metadata or automatic unsafe tracing, no custom span reconstruction. Plain native lifecycle construction unaffected; no telemetry claim until actual app lane and proof.
