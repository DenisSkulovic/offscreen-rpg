# DEV-04 | Safety closure and live acceptance

**Baseline inspected:** `0eac6c0da3dae9d62785922c24ef07b1ca23bf28` (DB-RESET-01 on same tree).

**Phase 1 — safety (PASS):** unchanged from prior receipt; focused regressions remain source-PASS.

**DB-RESET-01 (2026-12-03):** Demolished 30 historical SQL migrations and `tools/db-migrations/src/retired-schema/`; registry admits only Better Auth (`user`, `session`, `account`, `verification`, `rate_limit`). Fresh `0000_initial.sql` + journal/snapshot; `check:history`, `check:schema`, db-migrations tests 18/18 PASS; `@offscreen/db` unit 128/128 PASS. `dev_4` schema + drizzle ledger reset; tenant migration applied twice (noop); five auth tables + gate verified live.

**Phase 2–5 — live (PARTIAL):** `dev-4` (`offscreen-dev-4`, ports 13112–13115) on `/home/dskul/projects/offscreen-rpg`, `OFFSCREEN_DEV_OAUTH_FILE` set. `pnpm dev` passed reconcile through **migration** (prior `library_adoption` blocker cleared). **game-web** READY: `GET /healthz/ready` 200, `GET /sign-in` 200 (port-forward 13112). **game-api** READY: `GET /api/health/ready` 200 `{"status":"ok"}` (13113). **game-worker** BLOCKED: CrashLoopBackOff — startup probe `http://:3003/startup` connection refused; logs show compile-watch only (no HTTP listener). Temporal pong, source-sync edit proofs, park/restart timings **NOT RUN** (worker gate).

**Retained:** `pnpm dev` session running on host; worker failure is the active acceptance blocker.

**Next gate:** restore dev-slot worker startup (probe/listen after compile-watch) before completing DEV-04 Temporal/source/park proofs.
