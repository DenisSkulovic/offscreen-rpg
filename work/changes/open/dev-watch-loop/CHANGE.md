# DEV-WATCH-01 | `pnpm dev` recompiles and reloads on edits

Compact direct Change, commissioned by the owner on 2026-12-08. Branch `change/dev-watch-loop`. **Not merged. Corrected candidate awaiting review.** How it behaves and its limits: [development runbook](../../../../docs/runbooks/development.md#daily-use).

## Outcome

`pnpm dev` stays running while source is edited, tolerates broken code and stops cleanly. It replaces `tsc-watch`, `pnpm --parallel` and the background Worker shell job with `turbo watch`.

## Review of `0c9010354` and what changed

| Finding                             | Correction                                                                                                                                             |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| H01 failed compile published output | `noEmitOnError` in the shared TypeScript config                                                                                                        |
| H02 Ctrl-C killed the Worker        | Launcher runs Turbo's binary; `pnpm exec` delivered a second signal that Turbo treats as force                                                         |
| H02 restart on edit                 | **Limitation, no alternative built:** Turbo kills a restarted (`interruptible`) task within about a second. The Worker is no longer restarted on edits |
| H03 Worker skipped admission        | Worker's only launch route is `play worker`                                                                                                            |
| Clean builds                        | `build` is unchanged from `main`; a separate uncached `compile` task serves the watch loop                                                             |
| API alone                           | `pnpm --filter @offscreen/api dev` compiles and restarts again                                                                                         |

Found while correcting: apps never started if the first compile failed (`--continue=always`), and `node --watch` stayed dead after a clean build deleted `dist/` (Turbo now restarts the API instead).

## Evidence (WSL2, scripted mode, no provider calls)

| Check                                                                                                  | Observed                                                          |
| ------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| Launcher tests                                                                                         | 41/41 PASS                                                        |
| Image and chart source tests                                                                           | 13/13 PASS                                                        |
| `apps/api` `admin-startup.test.mjs` (failed once on CI)                                                | 6/6 PASS locally                                                  |
| Start with a type error                                                                                | API, Web and Worker came up on the last good output               |
| Type error while running                                                                               | Error printed, output not rewritten, bad code never ran           |
| Fix after an error                                                                                     | API listening again after about 11 s                              |
| Ten edits in about 2 s                                                                                 | One API start, running the last edit                              |
| Ten alternating edits                                                                                  | Watcher stayed up, no file-watch errors                           |
| Clean `story-play` build beside the loop                                                               | API and Web stayed up; the next edit reached the API              |
| Browser edit in `packages/web/authn`                                                                   | Hot reload in 0.3 s without page reload, also after a broken edit |
| Ctrl-C with a 20 s activity running (synthetic workload, real `runTemporalWorker`, Turbo and Temporal) | Activity completed and was recorded, then the Worker stopped      |
| Edit during that activity                                                                              | Worker untouched                                                  |
| `play worker` with Redis stopped                                                                       | Refused                                                           |

NOT RUN: live mode, a real Story Play activity during shutdown, image build, repository-wide lint, typecheck and tests, and the two `main` commits after `9cf2a3c88` at runtime.

## Cost of this shape

An edit to a shared backend package takes the API down for about 11 s: package compile about 4.5 s, API compile about 3.3 s, database ownership check and boot about 3 s. The first candidate took about 5 s with the API up while compiling, but only because its builds never deleted `dist/`.

## CI

`main` at `9cf2a3c88` already failed the same code, database, infrastructure and documentation jobs. Infrastructure, database and documentation failures matched. The one test that failed only on `0c9010354` passes locally.
