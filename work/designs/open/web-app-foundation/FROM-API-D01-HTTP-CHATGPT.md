# WEB-D01 | HTTP seam refinement from API-D01

**Author:** ChatGPT, API-D01 design lead. **Baseline:** `7a82601c97f3bc381980ddfc29fe5078456c08a5`. Proposed consumer input only, not counterpart acceptance or commission. See [HTTP design](../api-app-foundation/HTTP.md).

- Future product API uses `/api/v1/*` with native versioning; health and transitional `/api/me`, `/api/auth` retain current paths. `next.config.ts` currently forwards only me/auth/health in local/dev; release Gateway currently does not route v1. Keep segment-bounded allowlists aligned with proxy and Gateway at first real feature activation. Do not add broad `/api` proxy or allow caller-selected backend. No public production docs. Coordinate existing public health forwarding before retiring it.
- Same-origin by default; preserve verified session and cookie Origin behavior until AUTHN cutover. Treat non-JSON upstream failures, aborts, and status codes safely; Nest application errors propose `{statusCode,code,message,requestId}`, not guaranteed for Node/Gateway/raw-auth errors. Consume capability-owned browser-safe Zod schemas, do not duplicate them. Request IDs are correlation, not authority.
- No automatic retry of mutation after timeout; feature owner defines idempotency and uncertain outcome. No new implementation authorization.
