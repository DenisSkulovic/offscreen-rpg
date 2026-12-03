# AUTHN-D01 | HTTP seam refinement from API-D01

**Author:** ChatGPT, API-D01 design lead. **Baseline:** `7a82601c97f3bc381980ddfc29fe5078456c08a5`. Proposed consumer input only. See [HTTP design](../api-app-foundation/HTTP.md).

- Current raw Better Auth handler is mounted before ordinary 64 KiB JSON parser and is not governed by Nest filters/pipes. Select library-supported bounded credential request admission and safe native response handling; prove actual raw handler limits, malformed/oversize input, OAuth callback compatibility, timeouts and drain. Do not impose JSON-only parser on native auth protocol.
- Current `x-offscreen-client-ip` is overwritten with socket peer; this may represent Next or Gateway, not actual client. API starts with trust proxy false; no trust-all or fixed hop count. Decide trustworthy client attribution with Web/infra and real path tests before depending on per-client rate limits. Preserve current rate limiting, secure cookie and Origin protections until safe cutover; no fake actor or identity bypass.
- Package owns session, cookie/CSRF, credential and native auth protocol semantics. App mounts thin handler and guard; existing `/api/me` consumer must be reconciled. Application error shape does not override native library protocol. No identity data deletion or source commission.
