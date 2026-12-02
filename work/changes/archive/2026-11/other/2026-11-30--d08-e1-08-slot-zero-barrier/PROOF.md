# D08-E1-08 | assigned proof

**State:** Source gate PASS 2026-12-01 at `d5898100c`: `node --test tools/dev-environments/test/d08-zero-barrier.test.mjs` 99/99. Cluster and native NOT RUN. Refined proof cases and ownership: [SLOT-CONSTRUCTION.md](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/SLOT-CONSTRUCTION.md). Source construction gate, focused test gate and later qualification distinct. From repo root: `node --test tools/dev-environments/test/d08-zero-barrier.test.mjs`; 09 uses installed Helm through existing renderer test helper (no cluster).

| Task | Required discriminator |
| --- | --- |
| T01 | Desired zero + old endpoint or relevant ReplicaSet capable of creating Pod must fail. |
| T02 | Foreign or stale UID/RV, missing observation, old endpoint, failed patch/readback never allows release. |
| T03 | Only complete positive disabled re-observation authorizes next step. |

Only test owner runs its assigned checks; other cards carry source postconditions. Joint 11 owns whole selected source/legacy integration; 12 owns maintained native harness, not permission to run it. Record exact SHA, installed pins where relevant, command, status and case results. Stop on failed indispensable gate or material mismatch, retain unrun evidence as NOT RUN. Do not claim fixture, model, source or sandbox contrast is native slot adoption. [Permanent proof programme](../../../../../../docs/technical/platform/verification-programmes.md#d08-authenticated-application-integration-e1).
