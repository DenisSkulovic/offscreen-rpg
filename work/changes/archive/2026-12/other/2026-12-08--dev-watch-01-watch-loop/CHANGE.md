# DEV-WATCH-01 | `pnpm dev` recompiles and reloads on edits

Compact direct Change, commissioned by the owner on 2026-12-08. **Done at source scope.** Candidate `df11cb5a9` independently confirmed for source integration on 2026-12-08. How it behaves and its limits: [development runbook](../../../../../../docs/runbooks/development.md#daily-use).

## Outcome

`pnpm dev` stays running while source is edited, tolerates broken code and stops cleanly. It replaces `tsc-watch`, `pnpm --parallel` and the background Worker shell job with `turbo watch`.

## Decisions

- **Builds are incremental and keep old output** (owner approval, 2026-12-08), so the API keeps running while packages compile. `pnpm build:clean` is the clean build. This replaces the MONO-D01-04 rule that every `tsc` build deletes its `dist/`.
- **The API restarts under `node --watch`** and checks the database before every start. If the check fails it waits, because a process that dies before loading the application is never restarted by an edit.
- **A failed compile writes nothing** (`noEmitOnError`).
- **Worker restarts are manual.** Turbo kills a restarted task within about a second, which would cut off in-flight activities.
- **Ctrl-C drains the Worker** because the launcher runs Turbo's own binary; `pnpm exec` delivered a second signal that Turbo treats as force.
- **The Worker's only launch route is `play worker`**, with its database and service checks.

## Evidence (WSL2, scripted mode, no provider calls)

| Check                                        | Observed                                                                                          |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Launcher tests                               | 42/42 PASS                                                                                        |
| Image source tests                           | 6/6 PASS                                                                                          |
| `pnpm build:clean` with a planted stale file | 22/22 tasks, stale file gone                                                                      |
| Edit in `story-play`                         | New code serving after 14 to 17 s; API not ready for about 3 to 5 s of that                       |
| Type error while running                     | API stayed ready, output not rewritten, bad code never ran                                        |
| Fix after an error                           | New code serving                                                                                  |
| Start with a type error                      | API came up on the last good output; the fix applied                                              |
| Ten edits in about 2 s                       | One API restart, running the last edit                                                            |
| Database stopped, then an edit               | API refused and printed why once; started by itself when the database returned; next edit applied |
| Edits during a run                           | Worker started once                                                                               |
| Ctrl-C                                       | Terminal released, ports free, no processes left                                                  |

Carried over from the earlier candidate, where this code path is unchanged: Ctrl-C with a 20 s synthetic activity running let it complete before the Worker stopped, and a Web edit hot-reloaded in the browser without a page reload.

NOT RUN: live mode, a real Story Play activity during shutdown, API image build, local Admin entry under watch, repository-wide lint, typecheck and tests.

## Known cost

Turbo caching is off in the watch loop, so every edit re-runs the incremental `tsc` of every upstream package. That is most of the 14 to 17 s.

## Join with GAME-OBS-04

`main` at `ca928f2a9` was merged in first. The optional telemetry calls are in all three launches: `run_worker()`, `api-start|api-watch` and `web`. On the merged tree: launcher, observability custody and image source tests 95/95 PASS; one scripted start, shared-package edit and Ctrl-C PASS, with observability not configured.

## CI

On `df11cb5a9` the code, database, infrastructure and documentation jobs failed with the same failure lines as `main`; identity passed. No candidate-specific regression.
