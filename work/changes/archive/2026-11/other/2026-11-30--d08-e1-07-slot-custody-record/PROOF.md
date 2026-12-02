# D08-E1-07 | assigned proof

**State:** Source gate PASS 2026-12-01 at `2c665d2e6`: `node --test tools/dev-environments/test/d08-fixture.test.mjs` 25/25. Slot, cluster and native NOT RUN. Refined proof cases and ownership: [SLOT-CONSTRUCTION.md](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/SLOT-CONSTRUCTION.md). Source construction gate, focused test gate and later qualification distinct. From repo root: `node --test tools/dev-environments/test/d08-fixture.test.mjs`; 09 uses installed Helm through existing renderer test helper (no cluster).

| Task | Required discriminator |
| --- | --- |
| T01 | Wrong command/version/slot, duplicate flags/keys, symlink, invalid IDs fail, no ambient activation. |
| T02 | Wrong hash/path/owner/phase, lost handoff/unknown read refuse; orphan alone never authorizes. |
| T03 | No partial record or fallback authority; ordinary selections preserve old semantics. |

Only test owner runs its assigned checks; other cards carry source postconditions. Joint 11 owns whole selected source/legacy integration; 12 owns maintained native harness, not permission to run it. Record exact SHA, installed pins where relevant, command, status and case results. Stop on failed indispensable gate or material mismatch, retain unrun evidence as NOT RUN. Do not claim fixture, model, source or sandbox contrast is native slot adoption. [Permanent proof programme](../../../../../../docs/technical/platform/verification-programmes.md#d08-authenticated-application-integration-e1).
