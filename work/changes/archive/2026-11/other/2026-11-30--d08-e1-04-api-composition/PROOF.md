# D08-E1-04 | assigned proof

**State:** Source gate PASS 2026-12-01 at `d1294b595`: `pnpm --filter @offscreen/api build` exit 0 and `node --test apps/api/test/d08-composition.test.mjs` 14/14. Real signal path and native NOT RUN. Refined proof cases and ownership: [API-CONSTRUCTION.md](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/API-CONSTRUCTION.md). Source construction gate, focused test gate and later qualification distinct. From repo root: `pnpm --filter @offscreen/api build`; then `node --test apps/api/test/d08-composition.test.mjs`.

| Task | Required discriminator |
| --- | --- |
| T01 | Missing or crossed context cannot invoke; no synthetic or legacy dependency imports. |
| T02 | No enabled runtime before profile binding; app.close/signal/startup fallback cannot close DB before started lane work settles. |
| T03 | No route effect through alias/head/options, no unintended 304 or late invocation, actual DB close order. |

Only test owner runs its assigned checks; other cards carry source postconditions. Joint 11 owns whole selected source/legacy integration; 12 owns maintained native harness, not permission to run it. Record exact SHA, installed pins where relevant, command, status and case results. Stop on failed indispensable gate or material mismatch, retain unrun evidence as NOT RUN. Do not claim fixture, model, source or sandbox contrast is native slot adoption. [Permanent proof programme](../../../../../../docs/technical/platform/verification-programmes.md#d08-authenticated-application-integration-e1).
