# IF-E1-15 | assigned proof boundaries

All checks NOT RUN. No executable source yet. [OPERATOR-QUALIFICATION-CONSTRUCTION.md](../../../../open/inference-foundation/OPERATOR-QUALIFICATION-CONSTRUCTION.md) owns detailed discriminators; preserve actual SQL/native/funded gates. Source-only assigned checks by card:

- T01: none — T04. Negative: Wrong role/db, symlink, permission, environment override, arbitrary target deny before mutation.
- T02: none — T04 and 16. Negative: Unowned or expired grant, wrong payer/purpose/approval, conflicting duplicate refuse.
- T03: none — T04. Negative: Forged actor/Run/latest-run/receipt ID cannot mutate; missing positive lookup authority refuses.
- T04: repo root: pnpm exec turbo run build --filter=@offscreen/inference-custody-cli... && pnpm --filter @offscreen/inference-custody-cli test && pnpm --filter @offscreen/usage-custody test. Negative: Runtime cannot invoke operator method; operator cannot dispatch; no command changes lane mode.

Do not claim provider-free mocks prove SQL concurrency, exact native scheduling, external eligibility or physical role/key cutover. Independent readiness pending; no commission.

IR-H01: static tests for wrong DB OID despite correct role, excess column/table/PUBLIC, membership/ownership, missing privilege, wrong role/method, altered issued payer/purpose/recipe. Actual role/column catalog discriminators are 16 SQL, not run during construction. No grant mutation or live role setup.

## T04 correction checkpoint (R01–R04)

Candidate: corrections on parked `6cebbc9f6`, branch `change/if-e1-15-operator-custody`; integration target `implementation/inference-foundation` at `c1ef41fc2`. Source checkpoint for planner inspection; not joined.

Assigned command, run from the worktree root with `&&` chaining and no pipe to mask exit status, redirected to a log:

`pnpm exec turbo run build --filter=@offscreen/inference-custody-cli... && pnpm --filter @offscreen/inference-custody-cli test && pnpm --filter @offscreen/usage-custody test`

- Run 1: exit 1. Build passed; CLI suite 10/10 pass; usage-custody 155 pass, 1 fail. Cause: a test-fixture sequencing error in the new missing-platform-scope case (a missing pointer issues no revision query). Source was correct.
- Run 2 (after the fixture-only fix): exit 0. Build 7/7 tasks; CLI suite 10/10 pass; usage-custody 156/156 pass.

Results by item:
- R01: `prepareReconcileClaimedAttemptLocked` requires a dispatched or uncertain attempt, the exact claim, the registered issuer and route hash, and a dispatch commitment that passes `dispatchPermitIdentityMatches`. Absent evidence is kept distinct from malformed evidence. Compatible claim-provenance and attempt partials are merged, and a malformed or contradictory partial refuses before lookup instead of becoming empty facts. Registered `openai` maps to returned `OpenAI`. The cross-package test feeds recovery-produced input into the built `createStoredClaimLookup`. Wrong generation, wrong issuer, contradictory or malformed evidence, a terminal attempt and an altered dispatch commitment all refuse with zero lookups.
- R02: `bindGrantInTransaction` now uses `resolveCurrentAuthority` (registered platform route, grant availability, owner/payer/run relationship), the funding-account and run predicates from admission, and `readScopePointerVector` before any insertion. A table of refusal cases (missing platform, route drift, wrong run, wrong payer, missing run, stopped account, missing platform scope, missing account scope, altered approval identity) asserts zero insertions. The existing duplicate and immutability matrix is unchanged and passes.
- R03: `runCliCommand` returns a structured outcome and calls neither `process.exit` nor stdout. `main` emits the result and sets `process.exitCode` only after the database and native client are closed. The dispatcher is composed with injected `createDatabase`, `createOperator`, `openNativeClient` and `lookupClaimed`. The shipped entrypoint injects nothing, so provider lookup stays disabled, there is no ambient credential or native target, and only the DB-deadline closure path is available. The namespace RPC and the Run description are each bounded to 5 seconds. Run identity is exact with `followRuns: false`; there is no latest-run fallback.
- R04: `createStoredClaimLookup` validates the registered issuer and claimed identity before transport, measures the 64KiB bound in UTF-8 bytes (a multibyte case is tested), and keeps the exact GET URL and 20-second deadline. It does no retry, and the transport is injected.

Limits (what these results do not prove):
- The composed CLI tests use an operator double that consumes the authority's `verifyTerminal` the way the recovery closure port does. Real closure eligibility is covered by the usage-custody recovery tests. Neither is a SQL or native-Temporal proof.
- Fake transactions do not evaluate WHERE clauses. SQL concurrency, role/catalog gates (IF-E1-16) and native scheduling are NOT RUN.
- `packages/commerce/usage-custody` `test` globs `dist/test/*.test.js`, so `test/cross/*` is not executed by that script. The R01 cross-package test therefore lives in `test/recovery.test.ts`.
- No SQL, native, provider, credential, deployment or funded activation.

## Planner follow-up: isolate cross-package proof

The R01 positive recovery-to-lookup test formerly loaded inference's compiled output from the ordinary custody test glob. Inference depends on custody; this introduced an undeclared reverse build-output dependency for custody-only test runs. Move the unchanged positive test into `test/cross/recovery-lookup.test.ts`, sharing only test fixtures in `test/fixture/recovery-harness.ts`. Keep the negative lookup-admission cases in the ordinary recovery suite. No production source, package dependencies, or prior assertions change.

After the assigned IF-E1-15 build, explicitly run both cross-package tests: `node --test packages/commerce/usage-custody/dist/test/cross/openrouter-settlement.test.js packages/commerce/usage-custody/dist/test/cross/recovery-lookup.test.js`. The ordinary custody suite must not require inference dist. IF-E1-16 must retain these explicit cross-package checks in joint proof. Planner did not execute local build/tests; local results follow.

Local post-relocation proof: assigned build, CLI suite, ordinary custody suite and both explicit cross-package test files exited 0.
