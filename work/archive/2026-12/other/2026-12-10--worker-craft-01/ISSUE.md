# WORKER-CRAFT-01 | Temporal host transport extraction

**Closed 2026-12-10** in the work cleanup: no longer current work. The reason and what never passed are in the [archive index](../../README.md). The text below is the record as it stood at closure.

**State: SOURCE JOINED — ACCEPTANCE PENDING.** Compact direct Change. The owner directed the join to `main` on 2026-12-07. An independent focused review was not performed. Not qualified. Not an architectural acceptance.
**Kind:** implementation, behavior-preserving organizational refactor.
**Authority:** owner compact direct commission WORKER-CRAFT-01.
**Integration target:** `main`, owner-directed squash. Independent review was not performed.

## Baseline

| Ref                | SHA                                                                                           |
| ------------------ | --------------------------------------------------------------------------------------------- |
| Planner-observed   | `c0cb526245618ad8d4ec00af9dca0a3abedb0af1`                                                    |
| Actual branch base | `0a50790a5efc28fa12c3a0ea509eb739eea02e35`                                                    |
| Worktree / branch  | `/home/dskul/projects/offscreen-rpg-worker-craft-01` · `change/worker-craft-01-temporal-host` |

## Custody reconciliation

- W6-07 CHANGE still lists `apps/worker/src/**` in its original scope and is not Done.
- Wave VI register (2026-12-07) releases committed source on `main` for a later task to consume, and serializes `apps/worker` as W6-07 then W6-10. Both of those writes are already in `0a50790a5`. The W6-07 worktree is clean and its branch tip is an ancestor of this base, with no `apps/worker` diff. No overlapping uncommitted Worker edit was found, so this Change edited the trunk copy.
- Qualification of the native Worker process remains W6-07 T06/T07 and is **NOT RUN** by this Change.

## Scope

Extract native Temporal `Worker.create` / connection / health projection / `run` / cleanup from `apps/worker/src/main.ts` into `apps/worker/src/transports/temporal.ts`; `main.ts` becomes generic entry with explicit `WORKER_ROLE` switch calling `runTemporalWorker`. Update `apps/worker/README.md`, `.agents/rules/architecture-boundaries.md` Worker shape sentence, WRK-D01 open design reconciliation, this Change record and `work/changes/open/README.md` entry.

**Exclusions:** no new transports, no domain workflow/activity edits, no dependency changes, no deployment changes. Do not modify `roles/story-play.ts`, `health.ts`, `config/env.schema.ts`, `test/start.test.mjs`, or `package.json`.

## Acceptance

**Positive:** build emits `dist/main.js` and `dist/transports/temporal.js`; typecheck and offline worker tests pass; `main.ts` has no `@temporalio/worker` import; no rabbitmq/bullmq/kafka/notify transport files.

**Negative:** runtime behavior, env names, funding admission semantics and test expectations unchanged.

## Proof

| Command                                                                        | Result                                                                                                                                                                    |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm exec turbo run build --filter=@offscreen/worker...`                      | PASS (15 tasks, then a later `@offscreen/worker` rebuild after the import wrap)                                                                                           |
| `pnpm --filter @offscreen/worker build`                                        | PASS (`dist/main.js` and `dist/transports/temporal.js`)                                                                                                                   |
| `pnpm --filter @offscreen/worker typecheck`                                    | PASS                                                                                                                                                                      |
| `pnpm --filter @offscreen/worker test`                                         | PASS (9/9)                                                                                                                                                                |
| `pnpm exec turbo run build --filter=@offscreen/api...` then `pnpm lint:deps`   | PASS (0 errors, 11 pre-existing warnings; module-graph 0 errors). An earlier `lint:deps` before the API build reported missing `dist` exports and is not a Worker defect. |
| Story-play durable integration suite and the `apps/worker` process on Temporal | NOT RUN — owned by W6-07 T06/T07                                                                                                                                          |

## planned-impact.v1

| Plane         | Change                                                                                                                                                                |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Product**   | unchanged                                                                                                                                                             |
| **Technical** | changed: `.agents/rules/architecture-boundaries.md` Worker shape; `apps/worker/README.md`; WRK-D01 open design status/baseline/§6; this Change and open Changes index |
| **Code**      | changed: move Temporal hosting to `transports/temporal.ts`; `main.ts` role switch only; behavior-preserving                                                           |
| **Related**   | changed: `work/changes/open/worker-craft-01/CHANGE.md`, `work/changes/open/README.md`                                                                                 |
