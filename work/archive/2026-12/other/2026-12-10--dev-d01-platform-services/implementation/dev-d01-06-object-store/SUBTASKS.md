# DEV-D01-06 | Serial tasks (PROPOSED, evidence-gated)

No dispatch before C-G01 PASS, OBJ agreement, packet readiness and commission. Executor rules as DEV-D01-05. Never contact a daemon, S3 endpoint or registry; all Docker/S3 interactions are injected stubs.

| Task                   | Writes only                                                                                                                                       | Proof                                                                                                                  |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| T01 custody            | new `infra/development/object-custody.mjs`, new `infra/development/object-custody.test.mjs`                                                       | `node --test infra/development/object-custody.test.mjs`                                                                |
| T02 config + IAM       | `infra/development/config.mjs`, `infra/development/config.test.mjs`, new `infra/development/seaweedfs-s3.json`                                    | `node --test infra/development/config.test.mjs`; JSON parse + policy shape assertions in test                          |
| T03 bootstrap client   | new `packages/foundation/object-storage/scripts/bootstrap-local.mjs`, new `packages/foundation/object-storage/test/unit/bootstrap-local.test.mjs` | `pnpm --filter @offscreen/object-storage test`                                                                         |
| T04 compose + launcher | new `compose.objects.yaml`, `scripts/dev-actions.sh`, `infra/development/compose.test.mjs`, `infra/development/launcher.test.mjs`                 | `bash -n scripts/dev-actions.sh`; `node --test infra/development/compose.test.mjs infra/development/launcher.test.mjs` |
| T05 docs + gate        | `docs/runbooks/development.md`, `infra/development/README.md`, `packages/foundation/object-storage/README.md`                                     | parent: scope diff, `git diff --check`, rerun T01–T04                                                                  |

**T01.** Exclusive setup of dir/lock/record; `flock` contention refusal; durable `attempted` written before first mutation; no revert; corrupted/partial/unknown record refuses; Desktop identity predicate positives/negatives (native Linux, remote, malformed); every state transition idempotent only by exact record.

**T02.** Two independent pairs, private modes, admin never emitted to any app role; IAM document exact (no Write/Admin for runtime, no wildcard resources).

**T03.** Stubbed SDK: absent → one create → both HeadBuckets → `ready`; existing bucket refuses; failure/abort/lost ack before/after create leaves `attempted` and reports recovery-required; never a second create; client destroyed in every path; no secrets in errors.

**T04.** `setup` (roles + custody only), `bootstrap` (lock; preflight absence of container/volume/network; `attempted`; `docker volume create --driver local` with three `offscreen.dev.*` labels; inspect; `up -d --wait object-store`; identity match; bootstrap client; identity recheck; `ready`), `up`/`restart` require `ready` + exact volume custody + runtime HeadBucket, `stop` allowed in any state on exact owned container. Supported engine check before every mutating action. Compose test asserts external volume binding, exact command, no `user:`, single loopback port, network options.

**T05.** Runbook: one-shot bootstrap, recovery-required meaning, never delete/re-create, Desktop WSL2-only support.
