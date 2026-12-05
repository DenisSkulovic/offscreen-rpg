# DEV-D01-08 | Proof schedule

All NOT RUN at planning.

| Gate | Before | Content |
| --- | --- | --- |
| D4-G00 | Readiness | Mechanism specimen above (done 2026-12-05, removed); read-only reviewer confirms the identity rules against `dev-actions.sh` |
| D4-G01 offline | Join | T01/T02 commands; negative table (opaque acceptance by unit tests with injected `io`; launcher tests cover exact, UNC, engine rules, distro derivation under the scrubbed `env -i` environment via the mandatory `wslpath` stub, opaque-Source refusal (absent `/mnt/wsl` entry) and the label-only negative); each T01 negative derives from one positive fixture changing one property and asserts a distinct code; each listed weakened verifier fails a named test; clean-run stderr has no `ExperimentalWarning`; existing infra tests keep passing, with the context-inspect format assertions (~271, 759, 1065) and every other changed argv assertion listed. **Recount** the tests and `launcher.test.mjs` lines at dispatch (the 74/1,275 figures were observed 2026-12-05 and are not authoritative). Receipt states the opaque hash is `sha256` of each bind source file path `P` (specimen-based reading of "sha256(source path)"). Residual risk (e): inode drift after rewrite-by-rename or `git checkout` makes the verifier refuse the owner's own container (fail-closed); recovery is a deliberate owner recreate |
| D4-G02 native (separate authority, owned disposable resources) | Closing DEV-04/05/07 | Exactly two disposable checkout fixtures and their owned named Docker resources, through the launcher (`pnpm dev:*`). Rows: both Desktop source forms (UNC, opaque); wrong-mount and foreign-resource refusal; DB isolation; credential and rewrite behavior; watcher and lifecycle (start/stop); the affected Redis and Temporal launcher paths. No foreign container mutation, no global prune, no recreation of ordinary development resources, no unrelated image upgrade, no broader engine allowlist. Preflight step 0 is read-only: record `wslpath -w /`, `env -i PATH=$PATH wslpath -w /`, docker context and info, and baseline inventories of `docker ps -a`, `docker volume ls`, `docker network ls` and `ls /mnt/wsl/docker-desktop-bind-mounts/*`; cleanup must restore the baseline exactly (diff) and `git worktree list` must show no fixtures. |

**D4-G02 ordered plan.**
0. Read-only preflight and baselines as in the row above.
1. Create fixtures `/home/dskul/projects/dev08-fixA` and `/home/dskul/projects/dev08-fixB` (git worktrees); confirm each `realpath` equals its path. Compose project names are derived by `infra/development/config.mjs` (`offscreen-<sha256(realpath)[0:16]>`), not chosen.
2. Pick distinct free high ports per fixture.
3. Run the rows above through `pnpm dev:*` in each fixture.
4. Refusals (wrong mount, foreign resource): assert stderr, exit 1 and unchanged container IDs.
5. Cleanup: `docker compose ... down -v` for the two derived projects only, then `git worktree remove --force` for both fixtures; no prune. Diff inventories against step 0.

## Receipt D4-G02 native (2026-12-05, tested head 5906ec959)

Two disposable worktree fixtures (`dev08-fixA`, `dev08-fixB`; projects `offscreen-a76252ccf057a8e5`, `offscreen-8592089a57fbb877`), Docker Desktop client/server 29.9.3, Compose 5.7.0, context `desktop-linux`, images already local (no pull). **PASS** for the rows run through `scripts/dev.sh`:
- Desktop opaque bind source accepted for PostgreSQL (both fixtures; first `db` creates, second reports the same container, no recreate); UNC accepted for Redis bind sources. Identity cross-check: mirror entry dev:ino equals the source file and hash equals sha256 of the path for both fixtures.
- Wrong mount refused: verifier with fixture B root against A's real container sources → `refuse unmatched-reported`; launcher with B pointed at A's project name refused (configuration invalid), containers unchanged.
- Foreign resource refused: a foreign container with the checkout's name → `conflicting PostgreSQL containers`, exit 1, container id unchanged.
- Wrong engine refused: `DOCKER_CONTEXT=default` → `Docker context must use a local unix socket`, no mutation; engine verifier: other pipe, other context name, SkipTLSVerify true all refused; real engine `ok desktop-pipe`.
- DB isolation: distinct runtime/migrate/superuser secrets per fixture; own credentials succeed, cross-fixture credentials fail authentication; secrets never printed.
- Inode replacement (rename over `postgres-init.sh`) → `PostgreSQL resource is not owned by this checkout (mount source)`, exit 1, container untouched (documented fail-closed limitation).
- Lifecycle: stop/start for PostgreSQL; Redis and Temporal `setup`/`up` healthy under the Desktop engine; Temporal `stop` exit 0.
**Not exercised / observed:** `service redis stop` returned exit 1 (not investigated; container removed by cleanup) — recorded as an open observation for the owner; UNC acceptance for PostgreSQL and the watcher were not natively reachable (Desktop yields opaque for PostgreSQL); no `sed` rewrite of credentials beyond the isolation check.
**Cleanup:** `compose down -v` for the two projects only, both worktrees removed. `docker ps -a`, networks, volumes and worktree inventories diff identical to the baseline (one anonymous volume from my own foreign-fixture container was removed by id). Four Docker Desktop-managed bind-mirror entries under `/mnt/wsl/docker-desktop-bind-mounts/Ubuntu-24.04/` (hashes of the fixture paths) persist after removal; they are Desktop-owned and were not touched. No prune, no foreign mutation.

## Receipt (2026-12-05)

Archived on owner acceptance and closure (tested 7fc39b3e0).

**Independent focused source review (2026-12-05, read-only): ACCEPT WITH RECORDED FINDINGS**, no Critical/High. Recorded: docs said D4-G02 NOT RUN (corrected to PARTIAL); the native receipt tested `5906ec959`, and `5906ec959..7fc39b3e0` changed no code (work text only); TOCTOU between probe and docker operation is accepted for the same-user developer boundary; the inode and opaque-mirror assumptions are observed Desktop internals on one version. Not read by the reviewer: the unit and launcher test fixtures.
