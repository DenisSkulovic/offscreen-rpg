# Migrate the schema

**Type:** runbook. **Environment:** [release](../../architecture/deployment.md#release). **Trigger:** a build that is being deployed must have its schema migrations applied to the database `lab`.

## Trigger

Step 4 of [deploy a version](deploy.md) sends you here. The migration runs before every rollout, and is a verified no-op when the build adds no migration.

Do not use this runbook to rewind a schema or to repair a failed migration. Neither has a procedure. Escalate instead.

## Authority

Running the migration changes the release database. It needs the owner's explicit authorization for this target, under [resource authority](../../../.agents/rules/decision-rights.md#resource-authority-and-live-operations). The deployment's authorization covers it when it names the migration.

## Impact

- Applies the build's pending migrations to the database `lab` on `lab-pg`, using the role `game_migrate`. Applied migrations cannot be undone ([schema changes](../../system/compatibility-and-delivery.md#schema-changes)).
- If the migration contains DDL, Web and API are drained to zero replicas, and the service is unavailable until [deploy](deploy.md) rolls out again.
- The Job has a deadline of 300 seconds.

## Preconditions

1. [Deploy](deploy.md) steps 1 to 3 are done. `BUILD_ID` and `REVIEWED_VALUES` are set in this shell, and `offscreen-api:$BUILD_ID` is loaded on the node.

   ```sh
   docker exec offscreen-test-control-plane crictl images | grep "offscreen-api.*$BUILD_ID"
   ```

   Expected: one line.

2. No migration Job is running or failed in `lab-edge`.

   ```sh
   kubectl --context kind-offscreen-test -n lab-edge get jobs -l app.kubernetes.io/name=game-migrate
   ```

   Expected: no Job, or only completed Jobs from earlier attempts.

3. Find the primary, then check the database ownership.

   ```sh
   PRIMARY=$(kubectl --context kind-offscreen-test -n lab-postgres get cluster lab-pg -o jsonpath='{.status.currentPrimary}')
   kubectl --context kind-offscreen-test -n lab-postgres exec "$PRIMARY" -c postgres -- psql -X -d lab -Atc \
     "SELECT pg_get_userbyid(datdba) FROM pg_database WHERE datname = 'lab'; SELECT nspowner::regrole FROM pg_namespace WHERE nspname = 'public';"
   ```

   Expected: `lab`, then `game_migrate`. Do not rerun grants and do not change schema owners here.

**Stop conditions.** Stop if any check fails or is ambiguous. Stop on any unknown Job, writer, Pod or owner, and escalate.

## Steps

1. **Review the migrations.** `<deployed-build-id>` is the build that runs now. Read it from the API image tag, `offscreen-api:<deployed-build-id>`.

   ```sh
   kubectl --context kind-offscreen-test -n lab-edge get deploy game-api -o jsonpath='{.spec.template.spec.containers[0].image}{"\n"}'
   git diff <deployed-build-id> $BUILD_ID -- packages/foundation/db/migrations
   ```

   Expected: the diff shows exactly the reviewed migrations, or nothing. Nothing means the migration is a no-op. On a first install, review the whole folder instead.

2. **Drain, if the migration contains DDL.** Skip this step only for a verified no-op, or for a change proven compatible with the running version. Running writers are never assumed compatible.

   ```sh
   kubectl --context kind-offscreen-test -n lab-edge scale deploy/game-web deploy/game-api --replicas=0
   kubectl --context kind-offscreen-test -n lab-edge wait --for=delete pod -l app=game-api --timeout=120s
   kubectl --context kind-offscreen-test -n lab-edge wait --for=delete pod -l app=game-web --timeout=120s
   ```

   Expected: both Deployments are at 0 replicas and no Pod of either remains. This step is safe to run again.

3. **Choose the attempt and render the Job.** `<attempt>` is a new identifier: lowercase letters, digits and hyphens, at most 40 characters. Never reuse one.

   ```sh
   export ATTEMPT=<attempt>
   JOB_FILE=$(mktemp)
   helm template offscreen-app infra/workloads/chart --namespace lab-edge \
     -f infra/workloads/profiles/release.yaml -f "$REVIEWED_VALUES" \
     --set migration.enabled=true --set-string migration.attempt="$ATTEMPT" \
     --show-only templates/migration-job.yaml > "$JOB_FILE"
   ```

   Expected: `$JOB_FILE` holds one Job named `game-migrate-$ATTEMPT`, with image `offscreen-api:$BUILD_ID`. Its `DATABASE_URL` comes from Secret `game-db-migrate`, and `DB_MIGRATE_EXPECTED_DATABASE` and `DB_MIGRATE_EXPECTED_ROLE` are set. Read the file to confirm this before you continue.

4. **Create the Job, once.** **Point of no return.**

   ```sh
   kubectl --context kind-offscreen-test -n lab-edge create -f "$JOB_FILE"
   kubectl --context kind-offscreen-test -n lab-edge wait --for=condition=complete job/game-migrate-$ATTEMPT --timeout=330s
   kubectl --context kind-offscreen-test -n lab-edge logs job/game-migrate-$ATTEMPT
   ```

   Expected: the Job completes, and the log reports the migrations applied, or no pending migration. Running `create` again fails with `AlreadyExists`. Never delete a Job and create it again under the same attempt.

## Verification

1. The Job's Pod used the expected image and exited with code 0.

   ```sh
   kubectl --context kind-offscreen-test -n lab-edge get pods -l job-name=game-migrate-$ATTEMPT -o jsonpath='{.items[0].status.containerStatuses[0].imageID} {.items[0].status.containerStatuses[0].state.terminated.exitCode}{"\n"}'
   ```

   Expected: the API image ID that [deploy](deploy.md) recorded, then `0`.

2. The migration ledger is owned by `game_migrate` and has one row per migration in the build.

   ```sh
   kubectl --context kind-offscreen-test -n lab-postgres exec "$PRIMARY" -c postgres -- psql -X -d lab -Atc \
     "SELECT nspowner::regrole FROM pg_namespace WHERE nspname = 'drizzle'; SELECT count(*) FROM drizzle.__drizzle_migrations;"
   ```

   Expected: `game_migrate`, then the number of entries in [`_journal.json`](../../../packages/foundation/db/migrations/meta/_journal.json).

Then return to step 5 of [deploy](deploy.md).

## Back out

- **Before step 4:** remove the rendered file with `rm "$JOB_FILE"`. If you drained in step 2, restore the running version with the command below. Expected: both Deployments are available again.

  ```sh
  kubectl --context kind-offscreen-test -n lab-edge scale deploy/game-web deploy/game-api --replicas=1
  ```

- **After step 4:** there is no back out. The database is never rewound, and no down migration exists. If the Job failed, timed out or its outcome is unknown, keep the Job, its Pod and its logs, do not roll out, and escalate. A new attempt is allowed only after the actual outcome has been reconciled against the ledger, and it uses a new `ATTEMPT`.

## Escalation

Escalate to the owner, and to the [`@offscreen/db`](../../../packages/foundation/db/README.md) maintainer, when the Job fails, times out or ends in an unknown state, or when the ledger does not match the build. Record the attempt, the image ID, the Job status, the logs (with credentials redacted) and the ledger query results in the issue record that authorized the deployment. Never replay a migration whose outcome is unknown ([durability and recovery](../../system/durability-and-recovery.md#required-behavior)).

**Exercised:** Not exercised
