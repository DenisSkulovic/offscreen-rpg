# GAME-OBS-02 | Native Worker observability foundation

**State: DONE AT SOURCE SCOPE.** Compact direct Change, joined to `main` at `1918dde96`. Independent review ACCEPT of `71f02d3ebde288e7d1bdad9507400e5730a9292e`.

## Authority

Owner commission 2026-12-08. Base: `main` `82bd4f8ab84f3d45e23c9bf9b9a0cdb644d846cb`. Branch `change/game-obs-02-worker-observability`, worktree `/home/dskul/projects/offscreen-rpg-game-obs-02`. Target `main`, squash join after review.

## Outcome

The Worker starts the shared telemetry SDK (`game-worker`, no traces, off by default) before Pino, Temporal or role composition load. It writes fixed `worker starting`, `worker stopped`, `worker failed` and `worker diagnostic` records, `main.ts` owns telemetry startup, one awaited shutdown and the exit status; shutdown also covers a host that fails to load or start. `host.ts` runs the workload, records its lifecycle and returns whether it succeeded. Configuration refusals stay on local stderr. The telemetry configuration reader is shared by API and Worker from `@offscreen/observability/config`. Temporal signal handling, draining, grace times and Story Play execution are unchanged.

## Scope

`apps/worker` entry and host, its tests, manifest and README; `packages/foundation/observability` configuration subpath, tests, manifest and README; the re-export in `apps/api/src/config/telemetry.ts`; `pnpm-lock.yaml`; this record and the open Changes index.

**Exclusions:** Collector admission, development launcher projections, activity instrumentation, financial execution, provider dispatch, Workflow behavior, deployment, resource lifecycle repairs, new external dependencies. No Docker, paid calls or native qualification.

## Proof

| Check                                                                                | Result                                        |
| ------------------------------------------------------------------------------------ | --------------------------------------------- |
| `turbo run build` for Worker, API and their dependencies                             | PASS                                          |
| `@offscreen/observability` tests                                                     | PASS (12/12)                                  |
| `@offscreen/worker` tests                                                            | PASS (20/20); see below                       |
| `@offscreen/api` tests                                                               | PASS (80/80)                                  |
| Typecheck: observability, Worker, API                                                | PASS                                          |
| `pnpm lint:deps`                                                                     | PASS (exit 0; warnings only)                  |
| Prettier on changed source, tests, manifests and READMEs                             | PASS                                          |
| ESLint on changed source and tests except `start.test.mjs`                           | PASS                                          |
| ESLint on `apps/worker/test/start.test.mjs`                                          | FAIL, 7 errors, the same count as on the base |
| Built entry with export enabled toward a closed port and an incomplete configuration | refused and exited 1 in 2.5 s                 |

## Review

Focused review of `68bf67ad4`: one blocking finding, **H01**, a failed dynamic import or logger construction skipped telemetry shutdown. Corrected as described under Outcome; `test/main.test.mjs` runs the built entry with a replaced host and telemetry SDK. With the `await` removed from the built entry, 3 of its 4 cases fail.

**ACCEPT**, candidate `71f02d3ebde288e7d1bdad9507400e5730a9292e` (2026-12-08, corrective confirmation, relayed by the owner). H01 is closed; no remaining blocking findings. The observations below and the native proof limits stand.

One run of the Worker tests on the reviewed source failed 4 of 16 while the machine's load average was about 100 on 12 cores: spawned processes in `start.test.mjs` have a 30 s timeout. The message of commit `66ed47e49` was written before that run was read; the re-runs on the same source passed.

**Remaining**, downstream qualification, NOT RUN: a Worker running against Temporal, signal drain followed by telemetry shutdown, and record or metric delivery to a Collector.

**Notes:** the role's callback reports (database, Redis, attempt start) are now all `worker diagnostic` until GAME-OBS-03. Web keeps its own copy of the telemetry reader, outside this scope.
