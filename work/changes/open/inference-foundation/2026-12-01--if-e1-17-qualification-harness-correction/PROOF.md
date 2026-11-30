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
- A SQL FAIL does not stop native groups in `all` (tested as current behavior).

## Coordinator closure battery (independent single run)

Declared closure at the candidate tree: build (usage-policy, usage-custody, inference, agent-core, inference-custody-cli, story-engine, agent-worker, db-migrations, temporal-runtime, db, chamber, with dependencies) exit 0; package tests usage-policy 35/35, usage-custody 155/155, inference 99/99, agent-core 43/43, inference-custody-cli 10/10, agent-worker 172/172; `db-migrations check:history` and `check:schema` PASS; explicit cross-package files (openrouter-settlement, recovery-lookup) 3/3; `node --check` on all five suite `.mjs` files; exact §5.2 closure build then `node --test --test-timeout=60000 tools/verification/suites/packages/inference/qualify.test.mjs` 79/79.

One unexpected result and its diagnosis: the first agent-worker run in this worktree failed 1 test (`bundle.test.mjs` "real compile with plugin … bytes match receipt", 171/172) because the turbo cache restored an `apps/agent-worker/dist` bundle receipt produced in another worktree whose hash differed from the in-test compile. After `turbo run build --filter=@offscreen/agent-worker --force` the suite passed 172/172. No production source changed; this is a stale build-cache artifact, not a source defect. Operators running the closure in a fresh worktree should expect to force that one build if the receipt test fails.

Still NOT RUN: all seven SQL groups, all five native groups, real Docker/Postgres/Temporal, funded activation. Held for planner: retired-id reuse discriminator (no production rule rejects reuse; production enforces retirement via admission quiescence); the unverified live assumptions listed above.
