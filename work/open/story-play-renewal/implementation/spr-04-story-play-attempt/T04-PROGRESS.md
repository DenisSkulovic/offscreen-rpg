# SPR-04 T04 | progress

Branch `change/spr-04-t04`.

## Built

- `src/renewal/attempt/recovery.ts`: `recoverAttempts({config, lookupExecution, startAttempt, limits?, signal?})`, one bounded pass, oldest first. `admitted`: start before its deadline; past it, fail with a null execution only when the engine reports none (SP-113). `sealed`: publish when the execution ended. `running`/`held` without a seal: when ended, fail only if every call and tool effect is known (`recovery-calls.ts`), else hold. Ended = engine `ended`, or `unknown` past `ATTEMPT_RUN_TIMEOUT_MS` (SP-111). A row's throw is raised after the pass. `DEFAULT_RECOVERY_LIMITS` (SP-199).
- `recovery-calls.ts`: `authorized`/`held` calls resolve from Usage's `attemptClearance` of the exact attempt (released, or settled with no flag); sends nothing.
- `close.ts`: `failAttempt` also ends `admitted` and `held`, takes a null execution.
- `worker/`: `lookupExecutionWith(client)`, `createRecoveryActivities`, `ensureRecoverySchedule`, `storyRecoveryWorkflow` (in the bundled file).
- Harness: `durable-harness.ts` (`provisionDurable`: Temporal test server, worker, kill/restart, failing lookups, stalled pass); `harness.internals`; driver `bind`/`attemptDeps`; driver `recover` passes the config.

## Findings

- Oldest-first can starve behind rows that stay held (the spec's order); a later change may need a cursor.
- A closed Workflow of an unbound attempt blocks a restart (REJECT_DUPLICATE); the attempt then fails at its deadline.
- `killWorker` is a graceful shutdown, not a crash; the kill durable case may not mean what it intends.
- `apps/` untouched.

## Verification

Story Play typecheck, spec tsconfig (`--noEmitOnError false`), eslint, prettier: clean. `pnpm build` PASS. Unit: see commit report. `pnpm check:structure`: FAIL only on files this change does not touch (legacy `commands/launch.ts`, `publication/publish-attempt.ts`, document-collections `editions/read.ts`). No database or Temporal suite run: NOT RUN.
