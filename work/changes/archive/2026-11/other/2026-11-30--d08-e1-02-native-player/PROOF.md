# D08-E1-02 | assigned proof

**State:** Source gate PASS 2026-12-01 at `f89898e68`: `pnpm --filter @offscreen/api build` exit 0 (after sibling dependency-package builds) and `node --test apps/api/test/d08-player.test.mjs` 7/7. Native NOT RUN. Refined proof cases and ownership: [API-CONSTRUCTION.md](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/API-CONSTRUCTION.md). Source construction gate, focused test gate and later qualification distinct. From repo root: `pnpm --filter @offscreen/api build`; then `node --test apps/api/test/d08-player.test.mjs`.

| Task | Required discriminator |
| --- | --- |
| T01 | Native invalid/throw remain 401/503, same-session tag unchanged; legacy resolver cannot mint D08 proof. |
| T02 | Invalid binding, missing cookie, native 401/503, mismatch 409 and no legacy proof path. |
| T03 | One native call; errors sanitized; no false grant by tag or fallback. |

Only test owner runs its assigned checks; other cards carry source postconditions. Joint 11 owns whole selected source/legacy integration; 12 owns maintained native harness, not permission to run it. Record exact SHA, installed pins where relevant, command, status and case results. Stop on failed indispensable gate or material mismatch, retain unrun evidence as NOT RUN. Do not claim fixture, model, source or sandbox contrast is native slot adoption. [Permanent proof programme](../../../../../../docs/technical/platform/verification-programmes.md#d08-authenticated-application-integration-e1).
