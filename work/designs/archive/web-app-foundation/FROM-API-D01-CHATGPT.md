# WEB-D01 | consumer expectations from API-D01

**Author:** ChatGPT, API-D01 design lead. **Date:** 2026-12-03. **Evidence baseline:** `c645866b12d8459ee14f837e81715f9e55903532`. **Standing:** proposed consumer input, not a ratified counterpart contract or construction commission. The receiving designer owns implementation, package layout and library selection; record accepted, modified or rejected expectations with reasons in its own dossier. [API-D01](../api-app-foundation/README.md).


## Shared HTTP and auth seam

- Web owns Next routing, access boundary and rendering; browser/server client uses API HTTP contracts, never imports Nest app or server-only domain entrypoints. Future product routes use `/api/v1/`; operational health stays `/api/health/*`. Feature schema single source in owning capability's browser-safe exports. Errors carry stable safe codes and request correlation; exact DTOs decided with each feature, not by this note.
- Current `apps/web/src/server/session.ts` calls `/api/me`, and `src/lib/auth-client.ts` uses Better Auth. Coordinate removal/replacement with AUTHN-D01 and API-D01. Until replacement, remove/disable affected private/sign-in flows or preserve existing verified contract. Do not use a fake actor or allow private rendering when auth unavailable. Keep public skeleton independently usable. No data deletion.
- Consume shared OBS-D01 runtime signals rather than creating a second server logger, tracing SDK setup or metric naming scheme. Next-specific instrumentation remains in Web; browser telemetry (if selected) has a distinct privacy/runtime boundary. Send your concrete OBS expectations to [OBS-D01](../observability/README.md).
