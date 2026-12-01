# IF-E1-19 | Assigned proof (planned matrix; actual results below; SQL/native NOT RUN)

| Gate | Expected | Negative |
| --- | --- | --- |
| T01 exact transition | original definition, DB timestamp, permanent marker/hash/receipt, CAS | platform retirement (even quiescent)/omission/mutation/reuse/invention/stale revision/same-revision alias/version mismatch; no write |
| T02 verified retirement | quiescent and expired exact history; prior marker can coexist with later active operation and unrelated revision | foreign-account active op; unresolved liability anywhere even aged; in-window attributable settled; contradictory charge/time/plan/unknown attribution via IF18 validator; nonterminal legacy; positive U/P or reserves; equivalent new ID with foreign operation refuses |
| T03 actual SQL discriminator | foreign/own open refusal, protected platform refusal, settled-current refusal, absolute DB expiry success, exact old charge, prior marker permanent, equivalent replacement global refusal then legal new definition | all exact negatives with unchanged pointer and immutable revision rows; no raw writes, no missing retired-ID proof |

T02 command in TASKS. T03 root: `pnpm --filter @offscreen/usage-custody test`; `pnpm --filter @offscreen/inference-custody-cli test`; `node --test --test-timeout=60000 tools/verification/suites/packages/inference/qualify.test.mjs`; changed MJS `node --check`, `git diff --check`. Rebuild affected compiled dependencies if T03 modifies typed code (otherwise T02 build is current). Exact command/result/SHA receipt; no tests reported passed here. Joint final offline closure reconciles IF17 assigned proof and all successor changes; owner separately authorizes actual SQL/native runner, maintains existing 1800s ceiling, 60s reserve, 120s cumulative group and custody contract. No production activation, no paid calls, no deployment. IF18 25 fixtures and 5 native groups still NOT RUN. Source closure not final Design acceptance.

## T03 task receipt (worker, uncommitted; baseline T02 57ae92cb7)

Changed: `tools/verification/suites/packages/inference/{fixture-db,sql-cases,qualify,qualify.test}.mjs`, `OPERATOR-QUALIFICATION-CONSTRUCTION.md` §6, this PROOF. No production source touched.

- Blocker removed: `SEGMENT_BLOCKERS`, the `blocker` evidence handling, the `P01-blocked` failure code and the runner's blocker-to-NOT RUN path; a NOT RUN segment journal row is now `segment-notrun-code-invalid`. Group-level ceiling/partial NOT RUN is unchanged.
- Fixtures: `snapshotOf` carries canonical prior markers (`scopeRetired`, maintained by every fixture publication and from persisted platform state); new `scopeState`, `submitScope` (real operator, caches re-read from persisted rows only on success) and `pollDbClockAtOrAfter` (absolute cutoff, safe integers, monotonic budget <=20000ms, 250ms poll). `pollDbClockPast` untouched.
- Case: `retirementIntegrity` (called inside `composite-budgets/scope-and-rollback` after the rollback check and before the fixed-window scenario; 25 segments kept) as in EXECUTION §3. Behaviour chosen where silent: proposed retiredAt for new markers is the ancient `2000-01-01T00:00:00.000Z` so a kept client timestamp is detectable; account cap 150000 for the 15s fixture; marker/negative arrays are built from the persisted previous snapshot; the case returns primitive facts (`retiredIdProof: 'database-proven'`, etc.), no `blocker` key.
- Offline tests: qualify.test.mjs 112 -> 119 (P01 test replaced by a blocker-removed test, net 0; +7: structure, arithmetic, poll helper, fake-backed shape, weakened-rule discriminators, refusal-writes negative, timing crossed). Not run by the worker as final battery: the parent runs the final gate. Worker run on this tree: 119 tests, 119 pass, 0 fail, exit 0; `node --check` clean on all four .mjs; `git diff --check` clean.

NOT RUN: the SQL case, every SQL segment (25), all native groups, `pnpm --filter` suites, any live PostgreSQL/Temporal/provider run. The in-memory operator model is a test double of the T01/T02 rules, not SQL proof.

## Final closure battery (offline source proof only, 2026-12-01)
Worktree `offscreen-rpg-if-e1-19`, source HEAD `07f822dd7` (T01 `bca898f25`, T02 `57ae92cb7`, T03 07f822dd7), based on the reconciled target `e16a4d75c` (IF-E1-18 joined). Parent-run; worker claims re-run independently. Observed model: Sonnet 5.5.

| Command | Exit | Result |
|---|---|---|
| turbo build (usage-custody, inference-custody-cli, inference, agent-core, agent-worker, db-migrations, with dependencies); agent-worker `--force` rebuild | 0 / 0 | PASS |
| `pnpm --filter @offscreen/usage-policy test` | 0 | 35/35 |
| `pnpm --filter @offscreen/usage-custody test` | 0 | 227/227 (was 197) |
| `pnpm --filter @offscreen/inference test` | 0 | 99/99 |
| `pnpm --filter @offscreen/agent-core test` | 0 | 43/43 |
| `pnpm --filter @offscreen/inference-custody-cli test` | 0 | 10/10 |
| `pnpm --filter @offscreen/agent-worker test` | 0 | 172/172 (after forced bundle rebuild) |
| cross openrouter-settlement + recovery-lookup | 0 | 3/3 |
| `qualify.test.mjs` | 0 | 119/119 (was 112) |
| db-migrations check:history / check:schema | 0 / 0 | PASS |
| `node --check` fixture-db, sql-cases, native-cases, qualify, qualify.test; `git diff --check` | 0 | |

T02 gate (authority, history, legacy-history, operator, dispatch, admission, new-history, legacy-cutover): 127/127 at `57ae92cb7`. Task dispositions: T01–T03 done (offline). No production visibility widened; no migration; no live resource.
NOT RUN: the new retirement-integrity SQL case, all 25 SQL segments and 5 native groups against real Docker/PostgreSQL/Temporal; funded runs. The P01 blocker is removed because a real discriminator now exists; it is constructed, not executed.
Unverified live assumptions: inference_attempt.dispatch_at is the original-dispatch source with one non-null row for the direct recipe; direct envelope fits the 150000 account cap; refused publishScopeSnapshot returns {kind:'refused', code}; invalid-history for an initial invented marker; the case's 15s sequence fits on a slow machine; lane-probe predicates in history.ts duplicate legacy-cutover verifyQuiescence (single-source follow-up).
