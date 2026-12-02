# D08-E1-01 | assigned proof

**State:** Source gate PASS 2026-12-01 at `8c1689991`: `pnpm --filter @offscreen/api build` exit 0 (after sibling dependency-package builds) and `node --test apps/api/test/d08-wire.test.mjs` 16/16. Native NOT RUN. Refined proof cases and ownership: [API-CONSTRUCTION.md](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/API-CONSTRUCTION.md). Source construction gate, focused test gate and later qualification distinct. From repo root: `pnpm --filter @offscreen/api build`; then `node --test apps/api/test/d08-wire.test.mjs`.

| Task | Required discriminator |
| --- | --- |
| T01 | Unknown/malformed/disabled route cannot reach proof; coalesced duplicate cookie or owner rejects. |
| T02 | If-None-Match:* never changes 200; no ETag or error owner tag; invalid grammar and oversize fail. |
| T03 | Exact 200/body/headers; invalid route/cookie/framing/body and status/tag rejected. |

Only test owner runs its assigned checks; other cards carry source postconditions. Joint 11 owns whole selected source/legacy integration; 12 owns maintained native harness, not permission to run it. Record exact SHA, installed pins where relevant, command, status and case results. Stop on failed indispensable gate or material mismatch, retain unrun evidence as NOT RUN. Do not claim fixture, model, source or sandbox contrast is native slot adoption. [Permanent proof programme](../../../../../../docs/technical/platform/verification-programmes.md#d08-authenticated-application-integration-e1).
