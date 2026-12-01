# IF-E1-17 | proof (T05 part B, offline source proof only)

Worktree `offscreen-rpg-if-e1-17`, branch `change/if-e1-17-qualification-harness-correction`, HEAD 4d50494fb plus uncommitted edits. Observed model: Sonnet 5.5.

## Actual receipts (single closure run, 2026-12-01)
| Command | Exit | Result |
|---|---|---|
| `pnpm exec turbo run build --filter=@offscreen/db... --filter=@offscreen/temporal-runtime... --filter=@offscreen/agent-core... --filter=@offscreen/inference... --filter=@offscreen/inference-custody-cli... --filter=@offscreen/story-engine... --filter=@offscreen/chamber... --filter=@offscreen/usage-custody...` | 0 | 34/34 tasks successful (cache hit, FULL TURBO) |
| `node --test --test-timeout=60000 tools/verification/suites/packages/inference/qualify.test.mjs` | 0 | 79 tests, 79 pass, 0 fail (was 57 tests, 7 failing/hanging) |
| `node --test packages/commerce/usage-custody/dist/test/cross/openrouter-settlement.test.js .../recovery-lookup.test.js` | 0 | pass |
| `pnpm --filter @offscreen/inference test` | 0 | 99 tests |
| `pnpm --filter @offscreen/usage-custody test` | 0 | 155 tests |
| `pnpm --filter @offscreen/inference-custody-cli test` | 0 | 10 tests |
| `pnpm --filter @offscreen/agent-core test` | 0 | 43 tests |
| `node --check` on fixture-db, native-cases, qualify, qualify.test, sql-cases (.mjs) | 0 each | |
| offline Workflow bundle check script | 0 | 5 ids, bundle 8255625 bytes |

Not run as part of the ten-package IF-E1-16 battery: only the four package suites above were commissioned for this closure.

## What the offline tests prove (T05)
Cooperative abort with ordered fake timers (abort observed before grace timer; no next group until settle; ignored abort -> `prior-group-unresolved`); resource intent/unresolved-intent with no destructive call; late acquisition cleaned only via owner receipt; disposal registry order/journaling; real journal (0600, O_EXCL, chain) and correspondence rejection of each tampering; scope parsing/verdicts/exit codes (PASS 0, PARTIAL 3, FAIL/NOT RUN 1, REFUSED 2); ceiling NOT RUN with fake clock; real `liveDeps` + runner over functional fakes (command adapter, pg Pool/Client, fake fixture/Temporal registrations, real fake-provider fetch) with exact context keys by source scan; real-route authority equals `inferenceRouteHash` and passes `verifyTrustedRouteDigests`; normalized observation equals real normalizer and digest covers `{observation, attemptId, wireHash, transport}`; every `h.<name>` call site exists on the real harness.

## Part-A defects found and fixed in this part
1. `qualify.mjs` `verifyJournalCorrespondence` rejected `late-acquired` after `resource-acquired` (`resource-lifecycle-invalid`), the exact sequence the runner journals for an acknowledged late acquisition; the transition table now allows it.
2. `qualify.mjs` `liveDeps` was not exported and had no injection seam, so composition could not be driven: it is now exported with an optional third `seams {cmd, lazy, pkg}` argument (default behavior unchanged).

## NOT RUN
All SQL groups (7), all native groups (5), funded/provider runs, real Docker/Postgres/Temporal acquisition. Not driven offline: real `createFixtureDb` against a fake Docker transcript and real `createNativeFixture` against Temporal (the composition test substitutes functional fake fixture modules for those two acquisitions). Behavioral operation-close vs dispose is proved only for the offline-checkable part (distinct functions, no `close` key, failed operation close does not dispose, dispose closes handles and later calls refuse); a SQL-backed close is NOT RUN.

## Held items (no status inflation)
- Retired-id reuse discriminator has no production rule: planner decision.
- Unverified live assumptions reported by workers: accepted-code lists; pg lock statement form; claim row keyed by attempt for `reconcileViaLookup`; probe needs at least one `storyteller_attempt` row; category-B placeholder argument assumption.
- The "again after historical receipt" second pass was not added.
- (Superseded by the continuation below: a SQL FAIL now stops every later group including native; native remains available through `--scope native`.)

## Coordinator closure battery (independent single run)

Declared closure at the candidate tree: build (usage-policy, usage-custody, inference, agent-core, inference-custody-cli, story-engine, agent-worker, db-migrations, temporal-runtime, db, chamber, with dependencies) exit 0; package tests usage-policy 35/35, usage-custody 155/155, inference 99/99, agent-core 43/43, inference-custody-cli 10/10, agent-worker 172/172; `db-migrations check:history` and `check:schema` PASS; explicit cross-package files (openrouter-settlement, recovery-lookup) 3/3; `node --check` on all five suite `.mjs` files; exact §5.2 closure build then `node --test --test-timeout=60000 tools/verification/suites/packages/inference/qualify.test.mjs` 79/79.

One unexpected result and its diagnosis: the first agent-worker run in this worktree failed 1 test (`bundle.test.mjs` "real compile with plugin … bytes match receipt", 171/172) because the turbo cache restored an `apps/agent-worker/dist` bundle receipt produced in another worktree whose hash differed from the in-test compile. After `turbo run build --filter=@offscreen/agent-worker --force` the suite passed 172/172. No production source changed; this is a stale build-cache artifact, not a source defect. Operators running the closure in a fresh worktree should expect to force that one build if the receipt test fails.

Still NOT RUN: all seven SQL groups, all five native groups, real Docker/Postgres/Temporal, funded activation. Held for planner: retired-id reuse discriminator (no production rule rejects reuse; production enforces retirement via admission quiescence); the unverified live assumptions listed above.

## Continuation T06–T08 (focused checkpoint, offline source proof only)
Baseline published `855089a0d`; this candidate adds sequential owned fixture segments. Observed model: Sonnet 5.5.

| Command | Exit | Result |
|---|---|---|
| `node --test --test-timeout=60000 tools/verification/suites/packages/inference/qualify.test.mjs` | 0 | 96 tests, 96 pass, 0 fail |
| `node --check` fixture-db, qualify, qualify.test, sql-cases, native-cases | 0 each | |
| `git diff --check` | 0 | |

Additional defect found by a no-undef scan and fixed: `fixture-db.mjs::snapshotLegacy` referenced an undefined `LEGACY_SNAPSHOT_TABLES` (present since IF-E1-16), which would have failed every live fixture at setup; the census constant is now defined. (`no-undef` otherwise clean; the `performance` hit is a Node global.)

The full package battery was not repeated (final closure obligation remains pending after this checkpoint).

**Proved offline (fakes only):** runner segment sequencing (23 segments, one active fixture), unique `sql/<group>/<segment>` identities, plain immutable evidence only, no acquisition after failure/cleanup ambiguity/journal failure, no destructive disposal while a case is unsettled (owner receipt retained), cumulative 120 s allowance with per-segment time reconciliation and journaled partial NOT RUN, correspondence rejection of omitted/repeated/out-of-order/substituted segments, missing acknowledgment, owner-receipt mismatch, duplicate identity, overlap and incomplete group PASS; native custody checks retained; two-mode legacy exclusion with the receipt never written and forward-only monotonic lane transitions under the shared lock; stable definition ids; native cancel closure ordering (source-level).

**NOT RUN (unchanged):** all 23 SQL segments and 5 native groups against real Docker/PostgreSQL/Temporal; `createFixtureDb` against a Docker transcript (the acknowledgment hardening is source-reviewed, not driven); every new harness path that touches SQL (`releaseLane`, `transitionLane`, `withPristineLane`, persisted-snapshot load, `runToPointAndReplace`, lane-held semantics).

**Unverified live assumptions introduced or retained:** the DB accepts the `new-exclusive -> disabled (receipt retained) -> new-exclusive` admin transitions with revision+1 (a real trigger/restriction contradicting them is a HELD proof issue, never a bypass); closing a settled/unused operation on a stopped account; terminal close of an operation with a single settled round; `dispatch-lost-control` durable snapshot equality across fixtures (revision numbers); `known-valid` observation kind label; `reserve()` on an existing attempt returns no handle.

**Held production obligations (not implemented, no production change):**
- **P01** retired-ID tombstones: `scope-policies.ts::validateStableDefinitionEvolution` rejects legitimate retirement while allowing omitted tombstones/reuse. `composite-budgets/scope-and-rollback` records `retiredIdProof: 'P01-blocked'`; the composite group is NOT qualified without the mandatory discriminator.
- **P02** `operator.ts` publishes scopes through the null-verifier `verifyScopePublicationHistory`; `history.ts`/`admission.ts` pass incomplete `LegacyFactEvidence`; fixture `authorityFor` still returns `unproved`. Historical rows are not removed, the verifier is not weakened, evidence is not fabricated.

## Source-acceptance corrections H01-H06 (offline source proof only)
Baseline `1586d4f65`. `node --test --test-timeout=60000 .../qualify.test.mjs`: 101 tests, 101 pass, 0 fail. `node --check` on fixture-db, qualify, qualify.test, sql-cases, native-cases: exit 0. `git diff --check`: exit 0. `no-undef` scan clean (the `performance` hit is a Node global). Full package battery not run.

Proved offline: real `createFixtureDb` error path driven through a test seam for the four owner functions (journal failure after acknowledgment during setup still performs owner cleanup, including when cleanup throws or fails, and the acknowledgment-append failure releases through the owner receipt; healthy-journal setup errors keep their code and journal the real disposition); unsettled native case is not destructively closed and its custody stays unresolved; P01 blocker is NOT RUN with stable code, fixture released, later work stopped, sanitized facts only, no generic override; canary introduced into and detected in the exact source response while the real normalizer still returns known-invalid and metering stays valid; static checks that the exact production codes are asserted and nonexistent `value.held`, synthetic terminal-outcome expectations and catch-anything replacement paths are gone; settlement-claims is split (`settlement-replay`, `reconciliation`), 24 fixtures in both manifests.

NOT RUN: all 24 SQL segments and 5 native groups against real Docker/PostgreSQL/Temporal.

Unverified live assumptions (exact codes taken from reading production source, not executed): `receipt-conflict` as the claim-collision code; `provider-unknown` for partial/missing metering and `provider-invalid` for the invalid-content failure code; the lookup reconciliation yielding `failed-known-usage`; closing the `held` operation left by known-invalid content through the real terminal port (`releaseLane`); replay of a settled lost-ACK attempt returning `delivered`; `already-pending` for reserve replay of reserved/dispatched attempts.

Also fixed: `settleCollidingCandidate` asserted a nonexistent `value.held` (historical-import collision) and now asserts the structured uncertain outcome, durable state and retained liability.

Held production obligations unchanged: P01 (the composite group reports `NOT RUN P01-blocked`), P02. No production source edited.

## Final closure battery (offline source proof only, 2026-12-01)
Worktree `offscreen-rpg-if-e1-17`, clean tree at `c70bd897e` (source identical to accepted `e92b180f0`; later commits are IF-E1-18/19 planning records only). Observed model: Sonnet 5.5. Production source unchanged.

| Command | Exit | Result |
|---|---|---|
| `turbo run build` (db, temporal-runtime, agent-core, inference, inference-custody-cli, story-engine, chamber, usage-custody, usage-policy, agent-worker, db-migrations, with dependencies) | 0 | 36/36 successful (cache) |
| `turbo run build --filter=@offscreen/agent-worker --force` (stale bundle-receipt cache guard) | 0 | 4/4 rebuilt |
| `node --test --test-timeout=60000 .../inference/qualify.test.mjs` | 0 | 101 tests, 101 pass, 0 fail, 0 cancelled, 0 skipped |
| `pnpm --filter @offscreen/usage-policy test` | 0 | 35/35 |
| `pnpm --filter @offscreen/usage-custody test` | 0 | 155/155 |
| `pnpm --filter @offscreen/inference test` | 0 | 99/99 |
| `pnpm --filter @offscreen/agent-core test` | 0 | 43/43 |
| `pnpm --filter @offscreen/inference-custody-cli test` | 0 | 10/10 |
| `pnpm --filter @offscreen/agent-worker test` | 0 | 172/172 |
| `node --test` openrouter-settlement + recovery-lookup (usage-custody dist cross tests) | 0 | 3/3 |
| `db-migrations check:history`, `check:schema` | 0 | PASS (0025 snapshot, 80 tables; schema no-op) |
| `node --check` fixture-db, native-cases, qualify, qualify.test, sql-cases | 0 each | |
| `git diff --check` | 0 | |

NOT RUN (unchanged, not passed): all 24 SQL segments and 5 native groups against real Docker/PostgreSQL/Temporal; funded/provider runs. Held: P01 (IF-E1-19), P02 (IF-E1-18), retired-id reuse discriminator, unverified live assumptions listed above. The archived packet is a source-scope closure, not qualification.
