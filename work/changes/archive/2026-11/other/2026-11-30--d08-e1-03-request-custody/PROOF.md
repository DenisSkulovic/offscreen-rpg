# D08-E1-03 | assigned proof

**State:** Source gate PASS 2026-12-01 at `bc22e15f6`: `pnpm --filter @offscreen/api build` exit 0 and `node --test apps/api/test/d08-request-lane.test.mjs` 24/24. Native NOT RUN. Refined proof cases and ownership: [API-CONSTRUCTION.md](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/API-CONSTRUCTION.md). Source construction gate, focused test gate and later qualification distinct. From repo root: `pnpm --filter @offscreen/api build`; then `node --test apps/api/test/d08-request-lane.test.mjs`.

| Task | Required discriminator |
| --- | --- |
| T01 | Truncated/oversize/error and loss never start auth; valid completed message survives ordinary close. |
| T02 | Old A callback during B cannot poison; timed out/late reject still retains capacity, drain waits real settlement. |
| T03 | Complete close delayed proof -> 200; late response/abort/no release until actual work; no stale mutations. |

Only test owner runs its assigned checks; other cards carry source postconditions. Joint 11 owns whole selected source/legacy integration; 12 owns maintained native harness, not permission to run it. Record exact SHA, installed pins where relevant, command, status and case results. Stop on failed indispensable gate or material mismatch, retain unrun evidence as NOT RUN. Do not claim fixture, model, source or sandbox contrast is native slot adoption. [Permanent proof programme](../../../../../../docs/technical/platform/verification-programmes.md#d08-authenticated-application-integration-e1).
