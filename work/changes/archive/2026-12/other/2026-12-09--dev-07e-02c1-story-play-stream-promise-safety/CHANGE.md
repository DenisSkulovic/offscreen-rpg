# DEV-07E-02C1 | Story Play stream promise safety (four floating promises)

**State: Done at source scope (2026-12-09).** Accepted candidate `66b30058d` (L01-corrected after review of `53d932256`). Squash-joined to `main` at `b876ef149`. Compact direct Change. First batch of DEV-07E-02C Story Play typed-rule corrections. No Design, packet-readiness review or task DAG.

## Authority

Owner commission 2026-12-09, integration target `main`. Planner-inspected baseline `de8a94f088504896b1d1c69deb02df0643948b2e`. Four `no-floating-promises` sites from [DEV-07E-01](../2026-12-09--dev-07e-01-native-type-aware-eslint/CHANGE.md). Remaining DEV-07E-02C findings are out of scope (stop before DEV-07E-02C2).

## Baseline and custody

| Item               | Value                                                                              |
| ------------------ | ---------------------------------------------------------------------------------- |
| Branch base        | `origin/main` `ff2cb0755d1818c01e9b9585464a2b1b2dc6d664`                           |
| Branch             | `change/DEV-07E-02C1-story-play-stream-promise-safety`                             |
| Worktree           | `/home/dskul/projects/offscreen-rpg-dev-07e-02c1`                                  |
| Integration target | `main`                                                                             |
| Primary checkout   | Left on local `main`; untracked `launch-selection.json` preserved                  |

## Scope

| Site                                             | Correction                                                                                       |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| `player-stream.ts` three `void pump()`           | `pump().catch(close)`                                                                            |
| `player-stream.ts` `close` unsubscribe           | try/catch around synchronous throw; retain `.catch` on returned Promise                          |
| `inspection/live/stream.ts` heartbeat interval   | synchronous callback calling `heartbeat().catch(close)`                                          |
| `inspection/live/stream.ts` `heartbeat`          | return when `closed \|\| checking`; `stillAllowed` in try/finally; `checking = false` in finally |
| `inspection/live/stream.ts` `close` unsubscribes | independent try/catch per unsubscribe                                                            |

No manifest, lockfile, CI, maintained ESLint config, public interface, stream limit, query or audit semantic changes.

## Independent review (candidate `53d93225625381485e4ccc8ef54e69f9796ffd6a`)

ChatGPT focused independent diff review 2026-12-09: **ACCEPT WITH MINOR CORRECTION.** Critical **0**, High **0**, Medium **0**, Low **1**. Production source accepted without changes.

| ID  | Finding                                                                                                                                                                                                                                                         | Resolution                                                                                        |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| L01 | `dev-stream.test.ts` sync-unsubscribe witness threw from preview unsubscribe first in the mock, so it did not prove cleanup continues after an *earlier* (hint) unsubscribe throws; slot witness used a second open instead of direct `limits` capacity check. | Test-only correction on the Change branch; no production edits. No separate review for this fix. |

## Proof

| Check                                                                                                      | Result                                                                                                                                                                                    |
| ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DEV-07E-01 `eslint.qualify-selected.config.mjs` on scoped production files                                 | **0** findings (five selected typed rules); no parser/project-service failures                                                                                                            |
| Maintained `eslint.config.mjs` on changed production and test files                                        | PASS                                                                                                                                                                                      |
| `pnpm --filter @offscreen/story-play typecheck`                                                            | PASS (after `pnpm --filter @offscreen/story-play... build`)                                                                                                                               |
| Compiled unit tests `progress-stream.test.js`, `dev-stream.test.js` (initial candidate `53d932256`)        | **28** pass                                                                                                                                                                               |
| Compiled unit tests `progress-stream.test.js`, `dev-stream.test.js` (**L01-corrected** candidate)        | **28** pass (hint-throw / preview-success witness; direct two-slot `limits.acquire` capacity check after close)                                                                           |
| Prettier on changed paths                                                                                  | PASS                                                                                                                                                                                      |
| Joined-tree `b876ef149` — typecheck, `dev-stream` + `progress-stream` unit tests, five-rule eslint on production files | PASS — **28** tests; **0** typed-rule findings on `stream.ts` and `player-stream.ts`                                                                                                    |

**Regression witnesses added**

- Player: synchronous unsubscribe throw during `close` does not escape, completes a waiting consumer, releases the stream slot (`progress-stream.test.ts`).
- Inspection: hint unsubscribe throws synchronously after removing its listener; preview unsubscribe still runs, clears channels, releases the slot (direct capacity acquire), and completes the iterator (`dev-stream.test.ts`, L01-corrected).
- Authorization/session failure on heartbeat and related paths: covered by existing `the idle heartbeat re-authorizes…`, `an ended session closes…`, and `no durable replay batch…` tests (retained).

## Candidates

| Revision     | Role                                                                                                                                 |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| `53d932256`  | Initial published candidate; production accepted; L01 on inspection sync-unsubscribe test.                                         |
| `66b30058d`  | L01-corrected candidate accepted for join; joined to `main` at `b876ef149`.                                                                              |