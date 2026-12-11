# W6-07 | Proof

All NOT RUN at planning. Provider-free: the scripted transport (D-4) on `synthetic_only` lanes. Nothing proven here carries over to live supplier behavior.

## Environment

- PostgreSQL 18 disposable instance behind `DB_TEST_ADMIN_URL`; Temporal dev server from the pinned `TEMPORAL_CLI` (CLI 1.10.1, server 1.32.2, SHA-256 as in `packages/ai/models/test/integration/durable/fixture-server.ts:28`), started per suite on loopback.
- Isolation: `unshare --net` as in `test:agent-durable`, with PostgreSQL reached over its Unix socket. If the disposable instance offers only TCP, run without `unshare` and keep the scripted transport plus a test `fetch` guard that fails on any non-loopback request.
- Unset variables mean NOT RUN, never PASS. No shared namespace, bucket or database.

| Gate                                     | Before | Content                                                                                                                                                                                                                                                                                                                                                              |
| ---------------------------------------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| G01 source                               | Join   | Build, typecheck, unit tests of `@offscreen/story-play` and `@offscreen/worker`; workflow import-closure test, Temporal workflow bundling and replay; `pnpm build`, `pnpm lint:deps` (JSON report `summary.error` 0), `pnpm lint:deps:test` and ESLint on the touched packages; db-migrations tests; `exports` resolve `./workflows`, `./worker`, `./admission` only |
| G02 native (T07)                         | Join   | Cases below                                                                                                                                                                                                                                                                                                                                                          |
| Joint scripted journey, T0 lock-hold p99 | W6-11  | Launch → foundation → opening → decision through HTTP                                                                                                                                                                                                                                                                                                                |

## G02 cases

**Owner-named cases:**

1. **Input erasure between T1 and T2.** A test hook pauses `generate-step` after T1 commits; `eraseContent` erases one input digest and commits; T2 refuses: Usage attempt `released`, step `failed`/`content-erased`, zero permits minted (vault counter), zero transport calls; the attempt closes `failed_known` after clearance. Reverse order (T2 holding the shared lock, erasure waiting): erasure commits after T2, the send proceeds, `erasure_pending_at` is set, and the execution is deleted after the attempt closes. Erasure before T1: no Usage attempt.
2. **Fresh dispatch authority.** Pause after T1, revoke the participant's play capability, resume: T2 refuses, Usage attempt `released`, step `failed` with the refusal code, zero permits (vault counter), zero transport calls. After a release, the next try has a new key and its own T1/T2; revoking the actor's play capability before that T1 refuses with no reservation; an operation past its deadline refuses; `maxPhysicalDispatches` exhausted refuses. Calling `authorizeStep` twice on one key mints one permit. No new try follows `dispatched`.
3. **Reserved-step recovery.** Kill the Worker process between T1 and T2 (hook + `SIGKILL`): `recover-step` returns `unsent`, `releaseUnsentStep` releases, a new try publishes; one charge. Race: a late T2 from the original and `releaseUnsentStep` started together, 50 iterations: exactly one commits; never both a permit and a release.
4. **Ambiguous commit outcomes.** A connection wrapper that fails after the body is delivered:
   - T1: the rerun replays the same row and reservation;
   - T2: no send; `recover-step` sees `unsent` (rolled back) or `unknown` (committed); `unknown` ends `held` with the reservation held, never released;
   - B: the rerun books once; a second differing observation becomes a sticky hold, not a second charge;
   - publish: readback by `admission_id` returns the publication.

**DUR §12 construction cases:** 1 ACK loss after B (zero extra sends); 2 kill after the scripted response, before B (`held`, no resend); 3 Activity timeout with the original still running, late B accepted; 6 `context_over_budget` with no send and `history_budget` at a step boundary; 7 the H-DUR-05 matrix; 8 clearance versus settlement lock races in both orders and a `lock_timeout` rollback; 9 Run binding: same Run idempotent, reset, replacement, wrong namespace or manifest refused before dispatch; 10 crash between commit and start, duplicate start, a blocked foundation never auto-admitted; 11 production startup refuses the script; 12 pinned deployment: an in-flight attempt finishes on build A after build B becomes current; 13 story and partial erasure: closed executions deleted, an open attempt cancelled and deleted after close; 14 late B racing `recover-step` and `close-finance` in both orders; 15 SIGTERM drains to B, `SIGKILL` leaves `held`, operator `reconcile_attempt` reaches `failed_known` and a retry offer; 16 `held` attempts keep no pinned build alive.

**Builders:** every `buildStepQuote`, `buildAttemptBinding` and `buildObservation` output parses with the Usage schema; two unequal `prepareWire` results end the step `wire-unstable` with no Usage attempt.

**Role:** every G02 case runs as the disposable composition fixture role (W6-04 T07).

**Effects:** a refused mixed batch, a halted turn and a classified fault leave `not_invoked` rows for every reserved ordinal; an unknown working mutation resolves through `resolveWorkingEffect`.

**Lifecycle:** production auto-advance admits the opening after the foundation; a reconciler run after a kill between the foundation commit and `admit-opening` admits exactly once; an unaffordable opening records `opening_block` and the reconciler never admits it.

## Owned elsewhere

- DUR §12 cases 4, 5 and the replay harness of 12: W6-07b. Case 17 (early effect id on the pinned route): W6-05 and the owner-held live proof.
- Funded activation, the id-less lane runbook, Usage lane concurrency and OD-W6-10: outside Wave VI construction.
