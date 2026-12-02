# D04-E1-21 | Frozen source map

All paths below relative to `packages/domain/campaign-authority/` at the frozen joined baseline in CHANGE.md. The new tests do not exist yet. Use compiled modules under `dist/server` and the real driver factory, not copied validators.

| Path | Git blob | Exact anchor |
| --- | --- | --- |
| src/server/service.ts | e9de031c78870b2dd08a0d7df87e5817bf9b62d9 | 65–82 Managed/managed; 124–179 DriverService/createDriverService |
| src/server/publication.ts | d95985e8253d76a5c4ab91aa3933312fcf700c05 | 93–117 PublishRefusal/PublishResult; 169–217 publish/observe; 219–305 fresh |
| src/server/recovery.ts | fa80a70388a5cae0b310e4595c86fff89ef78d28 | 104–119 Refused/RecoveryCapability; 151–170 private WeakMap; 262–320 reserveRecovery; 330–407 prep/observe; 429–467 burn/final deadline/consume/fence |
| src/server/result.ts | 75127f0490fa58d0567ad37c278d42f9740440df | effectEligible; adoptPrepared expects publish context; leave same selected caller tx in this slice |
| src/server/ports.ts | c9da2b3986c84e46db076b67b353604d05ce4187 | RegisteredOrigin host/scope/role, AuthorityAction; assertContext |
| src/server/index.ts | 8c7aeed01f7c8dda2b41ab6283c6380891e2ef3e | only service factories, no private claim or token constructor |
| test/fixture-contract.test.mjs | bf0fae4abf171ab574c6cb97abddb082d3153f42 | actual tuple vector layout and test-only helpers |

DB owner `packages/db/src/index.ts` exports `DatabaseTransactionError`; `transaction/errors.ts::classifyDatabaseError` preserves actual category, wraps application cause; `transaction/execute.ts::executeManagedTransaction` throws classified error, no retry when policy retry none. Do not edit DB owner. Selected CUSTODY §4.4 and PHYSICAL §4; construction §4.1. Actual complete same-child custody and retained facts remain H01/H06. Existing public codec suite and D07 source untouched.
