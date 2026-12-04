# API-D01 | Clean foundation reconstruction

**Owner direction:** Reconstruct the repository rather than preserve vibecoded implementation. API-D01 concerns a proper industry-standard NestJS app. Everything outside its responsibility is deleted or moved only if independently justified; poor code is deleted, not relocated. Write missing legitimate infrastructure. Authentication is a separate capability, not a reason to grandfather app-local implementation.

**Proposed:** E1 featureless deployable Nest host; native framework lifecycle and pipeline; one DB custody; honest health; bounded HTTP; safe errors, telemetry, versioning and OpenAPI; dev/release operational contract. Preserve active auth guarantees until coordinated AUTHN/WEB cutover, with no identity data deletion. Retain existing code only on its merits. The design candidate records the complete disposition and proof plan in `work/designs/archive/api-app-foundation/README.md`.

**Evidence:** Read-only source review at `811a757af9a96dd31d7e787436a4ad3643c728b4`. Web currently consumes `/api/me` and Better Auth; release readiness is TCP, dev uses HTTP; release injects obsolete game env. DB close is coalesced by its managed runtime. No tests or native operations executed; no code commission. Design draft is not independent review or ratification.

**Next:** Resolve runtime custody, shutdown and probe behavior at concrete installed versions, then construct the first bounded runtime evolution only after applicable review and commission. Coordinate auth removal and shared infra with their respective owners; do not dump old auth code into the new package.
