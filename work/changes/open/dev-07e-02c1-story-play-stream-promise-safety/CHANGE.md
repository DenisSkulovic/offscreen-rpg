# DEV-07E-02C1 | Story Play stream promise safety (four floating promises)

**State: IN PROGRESS.** Compact direct Change. First batch of DEV-07E-02C Story Play typed-rule corrections. No Design, packet-readiness review or task DAG.

## Authority

Owner commission 2026-12-09, integration target `main`. Planner-inspected baseline `de8a94f088504896b1d1c69deb02df0643948b2e`. Four `no-floating-promises` sites from [DEV-07E-01](../../archive/2026-12/other/2026-12-09--dev-07e-01-native-type-aware-eslint/CHANGE.md). Remaining DEV-07E-02C findings are out of scope.

## Baseline and custody

| Item               | Value                                                                              |
| ------------------ | ---------------------------------------------------------------------------------- |
| Branch base        | `origin/main` `ff2cb0755d1818c01e9b9585464a2b1b2dc6d664`                           |
| Branch             | `change/DEV-07E-02C1-story-play-stream-promise-safety`                             |
| Worktree           | `/home/dskul/projects/offscreen-rpg-dev-07e-02c1`                                  |
| Integration target | `main`; publish candidate only — no join before ChatGPT focused independent review |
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

## Proof

| Check                                                                      | Result                                                                                                           |
| -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| DEV-07E-01 `eslint.qualify-selected.config.mjs` on scoped production files | **0** findings (five selected typed rules); no parser/project-service failures                                   |
| Maintained `eslint.config.mjs` on changed production and test files        | PASS                                                                                                             |
| `pnpm --filter @offscreen/story-play typecheck`                            | PASS (after `pnpm --filter @offscreen/story-play... build`)                                                      |
| Compiled unit tests `progress-stream.test.js`, `dev-stream.test.js`        | **28** pass (includes sync-unsubscribe cleanup regressions; existing heartbeat/session/queue witnesses retained) |
| Prettier on changed paths                                                  | PASS                                                                                                             |

**Regression witnesses added**

- Player: synchronous unsubscribe throw during `close` does not escape, completes a waiting consumer, releases the stream slot (`progress-stream.test.ts`).
- Inspection: synchronous throw from one unsubscribe still runs the other, clears channels, releases the slot and completes the iterator (`dev-stream.test.ts`).
- Authorization/session failure on heartbeat and related paths: covered by existing `the idle heartbeat re-authorizes…`, `an ended session closes…`, and `no durable replay batch…` tests (retained).

## Candidate

Published on `change/DEV-07E-02C1-story-play-stream-promise-safety`; **not joined** to `main`. Await ChatGPT focused independent diff review.
