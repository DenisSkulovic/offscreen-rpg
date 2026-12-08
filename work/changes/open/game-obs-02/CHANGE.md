# GAME-OBS-02 | Native Worker observability foundation

**State: COMMISSIONED — IMPLEMENTING.** Compact direct Change.

## Authority

Owner commission 2026-12-08. Base: `main` `82bd4f8ab84f3d45e23c9bf9b9a0cdb644d846cb`. Branch `change/game-obs-02-worker-observability`, worktree `/home/dskul/projects/offscreen-rpg-game-obs-02`. Target `main`; no merge before independent review.

## Outcome

The Worker starts the shared telemetry SDK (`game-worker`, no traces, off by default) before Pino, Temporal or role composition load. It writes fixed `worker starting`, `worker stopped`, `worker failed` and `worker diagnostic` records, and awaits telemetry shutdown once after the host settles. Configuration refusals stay on local stderr. The telemetry configuration reader is shared by API and Worker from `@offscreen/observability/config`. Temporal signal handling, draining, grace times and Story Play execution are unchanged.

## Scope

`apps/worker` entry and host, its tests, manifest and README; `packages/foundation/observability` configuration subpath, tests, manifest and README; the re-export in `apps/api/src/config/telemetry.ts`; `pnpm-lock.yaml`; this record and the open Changes index.

**Exclusions:** Collector admission, development launcher projections, activity instrumentation, financial execution, provider dispatch, Workflow behavior, deployment, resource lifecycle repairs, new external dependencies. No Docker, paid calls or native qualification.

## Proof

Builds, focused observability and Worker tests, Worker and API typecheck, changed-file formatting and lint. Results: pending.
