# NEXT-E1-23 | Qualification bearer-refusal oracle correction

**State:** Done (source) 2026-11-30 on `implementation/nextjs-foundation`; api-integration build PASS; native qualification NOT RUN. **Base:** `975a327ebf2ffb81d332b868c69f0c4d0e4659b9`. Target `implementation/nextjs-foundation`; worktree `change/next-e1-23-bearer-oracle-correction`. [Group](../../../../../designs/archive/nextjs-foundation/implementation-record/README.md). Owner-assigned oracle correction; no production source change. No native execution, DB reset, deployment, install or provider call.

## Previous native evidence (input)

A2, A3, B1 and B2 PASS. A1 passed guarded bootstrap, stale-session and cross-user mutation refusals, body limit, positive write, idempotent replay and legacy compatibility, then failed at the `bearerRefused` assertion, which expected 401.

## Defect

The oracle was wrong, not the product. `INTERFACES.md` §A, `matchWebV1` (`web-v1-protocol.ts`, "Bearer credentials never reach identity resolution on v1") and `web-v1-protocol.test.mjs` require a present `Authorization` header on a v1 route to be refused before identity resolution as 400 `web_malformed`.

## Scope

`tools/api-integration/test/web-e1-qualification.integration.ts`, A1 only. Replace the 401 expectation. For bearer-only and bearer-plus-valid-cookie requests to `/api/web/v1/me`, assert: HTTP 400; JSON `code` `web_malformed`; `X-Offscreen-Web-Protocol: 1`; no `X-Offscreen-Owner`; no `Set-Cookie`. Add the distinct case: no bearer and no cookie returns 401. No other case or assertion changed.
