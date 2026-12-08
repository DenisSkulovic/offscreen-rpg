# GAME-OBS-02 | Native Worker observability foundation

**State: IMPLEMENTED — REVIEW PENDING.** Compact direct Change.

## Authority

Owner commission 2026-12-08. Base: `main` `82bd4f8ab84f3d45e23c9bf9b9a0cdb644d846cb`. Branch `change/game-obs-02-worker-observability`, worktree `/home/dskul/projects/offscreen-rpg-game-obs-02`. Target `main`; no merge before independent review.

## Outcome

The Worker starts the shared telemetry SDK (`game-worker`, no traces, off by default) before Pino, Temporal or role composition load. It writes fixed `worker starting`, `worker stopped`, `worker failed` and `worker diagnostic` records, and awaits telemetry shutdown once after the host settles. Configuration refusals stay on local stderr. The telemetry configuration reader is shared by API and Worker from `@offscreen/observability/config`. Temporal signal handling, draining, grace times and Story Play execution are unchanged.

## Scope

`apps/worker` entry and host, its tests, manifest and README; `packages/foundation/observability` configuration subpath, tests, manifest and README; the re-export in `apps/api/src/config/telemetry.ts`; `pnpm-lock.yaml`; this record and the open Changes index.

**Exclusions:** Collector admission, development launcher projections, activity instrumentation, financial execution, provider dispatch, Workflow behavior, deployment, resource lifecycle repairs, new external dependencies. No Docker, paid calls or native qualification.

## Proof

| Check                                                                                | Result                                        |
| ------------------------------------------------------------------------------------ | --------------------------------------------- |
| `turbo run build` for Worker, API and their dependencies                             | PASS                                          |
| `@offscreen/observability` tests                                                     | PASS (12/12)                                  |
| `@offscreen/worker` tests                                                            | PASS (16/16), twice at normal load; see below |
| `@offscreen/api` tests                                                               | PASS (80/80)                                  |
| Typecheck: observability, Worker, API                                                | PASS                                          |
| `pnpm lint:deps`                                                                     | PASS (exit 0; warnings only)                  |
| Prettier on changed source, tests, manifests and READMEs                             | PASS                                          |
| ESLint on changed source and tests except `start.test.mjs`                           | PASS                                          |
| ESLint on `apps/worker/test/start.test.mjs`                                          | FAIL, 7 errors, the same count as on the base |
| Built entry with export enabled toward a closed port and an incomplete configuration | refused and exited 1 in 2.5 s                 |

One run of the Worker tests on this source failed 4 of 16 while the machine's load average was about 100 on 12 cores: spawned processes in `start.test.mjs` have a 30 s timeout. The message of commit `66ed47e49` was written before that run was read; the re-runs on the same source passed.

**Remaining:** independent diff review before the join. NOT RUN: a Worker running against Temporal, signal drain followed by telemetry shutdown, and record or metric delivery to a Collector.

**Notes:** the role's callback reports (database, Redis, attempt start) are now all `worker diagnostic` until GAME-OBS-03. Web keeps its own copy of the telemetry reader, outside this scope.
