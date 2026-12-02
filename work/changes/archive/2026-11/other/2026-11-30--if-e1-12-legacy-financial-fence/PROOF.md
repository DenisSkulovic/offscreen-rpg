# IF-E1-12 | assigned proof boundaries

Source commit `f85e9ced2`. Turbo build of story-engine, usage-custody, and chamber: 32/32. Fence tests 6/6. usage-custody 147/147. story02 direct mock 10/10. Lab grant tests 25/25. Live Chamber tests NOT RUN. SQL lock and rollback NOT RUN and transferred to IF-E1-16. [LEGACY-CONSTRUCTION.md](../../../../open/inference-foundation/LEGACY-CONSTRUCTION.md) owns detailed discriminators; preserve actual SQL/native/funded gates. Source-only assigned checks by card:

- T01: none — T07 and 16. Negative: Missing/unknown mode or old activation receipt refuses before funding lock; old stop does not reopen.
- T02: none — T07 and 16. Negative: Exclusive lane cannot produce a transport plan or private ready result, even with synthetic marker.
- T03: none — T07 and 16. Negative: Exclusive refusal rolls back all campaign/admission mutations; no generation/op inserted.
- T04: none — T07 and 16. Negative: Provider-custody zero amount cannot bypass; wrong grant scope no update.
- T05: none — source compile T07; 16 actual SQL. Negative: Bootstrap never overwrites generic reserve; refused mode no INSERT/UPDATE; rollback on second write.
- T06: repo root: node --test scripts/repo-tools/testlab-grant-store.test.mjs scripts/repo-tools/testlab-funding.test.mjs. Negative: No writes on exclusive/past activation/missing singleton; no alternative lock namespace.
- T07: repo root: pnpm exec turbo run build --filter=@offscreen/story-engine... --filter=@offscreen/usage-custody... --filter=@offscreen/chamber...; node --test packages/story-engine/test/legacy-financial-fence.test.mjs; pnpm --filter @offscreen/usage-custody test. Negative: Marker-only/zero-cost/provider-custody/unknown issuer/duplicate claim/missing dispatch time refuse; actual legacy liabilities not released.

Do not claim provider-free mocks prove SQL concurrency, exact native scheduling, external eligibility or physical role/key cutover. Independent readiness pending; no commission.

IR-H03: T07 additionally `node --test tools/api-integration/legacy-engine-tests/story02-task-claim.test.mjs`; test each retained helper without scope, wrong tx, after callback/throw, exclusive/past activation, no writes. Verify private Writer exports absent and all direct callers first fence; actual campaign/Writer/Chamber SQL refusal and lock/rollback owned 16. Existing DB integration cases updated, not executed here.
