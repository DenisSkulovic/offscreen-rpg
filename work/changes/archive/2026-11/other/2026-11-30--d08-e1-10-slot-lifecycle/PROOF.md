# D08-E1-10 | assigned proof

**State:** Source gate PASS 2026-12-01 at `c66f3136c`: `node --test tools/dev-environments/test/d08-lifecycle.test.mjs` 35/35 (injected seams); dev-tilt and dev-v2-cli-startup unchanged vs baseline (5 pre-existing failures). Cluster and native NOT RUN. Refined proof cases and ownership: [SLOT-CONSTRUCTION.md](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/SLOT-CONSTRUCTION.md). Source construction gate, focused test gate and later qualification distinct. From repo root: `node --test tools/dev-environments/test/d08-lifecycle.test.mjs`; 09 uses installed Helm through existing renderer test helper (no cluster).

| Task | Required discriminator |
| --- | --- |
| T01 | Exact serving Pod/generation/receipt and route probe; wrong/current mismatch refuses. |
| T02 | Failed handoff/pending/child publication never exposes fixture or loses recovery evidence; partial rollout not ready. |
| T03 | Repeated park cannot bypass actual quiescence, stale enabled template cannot activate under default up, failed write preserves evidence. |
| T04 | Original process identity and pending state preserved, same-launch readiness only, disabled generation before release. |

Only test owner runs its assigned checks; other cards carry source postconditions. Joint 11 owns whole selected source/legacy integration; 12 owns maintained native harness, not permission to run it. Record exact SHA, installed pins where relevant, command, status and case results. Stop on failed indispensable gate or material mismatch, retain unrun evidence as NOT RUN. Do not claim fixture, model, source or sandbox contrast is native slot adoption. [Permanent proof programme](../../../../../../docs/technical/platform/verification-programmes.md#d08-authenticated-application-integration-e1).

