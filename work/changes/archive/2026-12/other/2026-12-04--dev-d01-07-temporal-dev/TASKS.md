# DEV-D01-07 | Serial tasks (PROPOSED, no dispatch)

Same executor rules as [DEV-D01-05 TASKS](../../../archive/2026-12/other/2026-12-04--dev-d01-05-redis-cache/TASKS.md): one executor, commissioned linked worktree, named anchors only, no daemon/image pull/real role files/dependency change, stop on interface contradiction.

| Task | Writes only | Proof |
| --- | --- | --- |
| T01 config | `infra/development/config.mjs`, `infra/development/config.test.mjs` | `node --test infra/development/config.test.mjs` |
| T02 compose + launcher | new `compose.temporal.yaml`, `scripts/dev-actions.sh`, `infra/development/compose.test.mjs`, `infra/development/launcher.test.mjs` | `bash -n scripts/dev-actions.sh`; `node --test infra/development/compose.test.mjs infra/development/launcher.test.mjs` |
| T03 docs + gate | `docs/runbooks/development.md`, `infra/development/README.md` | parent: scope diff, `git diff --check`, rerun T01/T02 |

**T01.** Two distinct canonical ports, collision with base and every valid optional metadata; exclusive create; no secret material.

**T02.** Allowlist `temporal` actions; `up -d --wait temporal`; `restart` waits for health; `stop` keeps the named volume. Compose test asserts the exact command array (namespace equals project, db file under `/home/temporal`), named volume mount at `/home/temporal`, two loopback ports only, network isolation, limits, no restart policy, base and redis models unchanged. Launcher stubs: label/volume/network refusals, no `down`/`-v`/prune, postgres and redis untouched.

**T03.** Runbook text from actual source only.
