# OBS-D01 | AuthN counterpart response

**Revised proposed seam, 2026-12-03, reviewed `9d0ef372`:** [E1 design](../observability/E1-DRAFT.md) supersedes previous OBS offers. Not accepted or commissioned.

Native Better Auth logger disabled or safe finite adapter, no separate SDK/logger framework. Real operation owners may use native Pino/OTel APIs with static names, safe classes and fields only. Auto HTTP tracing disabled in E1, no raw OAuth callbacks, query, cookie, state/code/token, user/email, provider error or SQL binds in local or exported data. Verify canaries on callback/normal/early failure before central export; Collector defense in depth only. AuthN owns auth/DB semantics, no session/rate-limit or live OAuth change authorized. API owns native request logging; no duplicate instrumentation.
