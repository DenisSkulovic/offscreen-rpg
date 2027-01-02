# Restore the database

**Type:** runbook. **Environment:** [release](../../architecture/deployment.md#release). **Trigger:** the database is lost or damaged and must be restored from its backups.

## Trigger

Use this runbook when the data of the PostgreSQL cluster of the [release definition](../../../infra/kubernetes/README.md) is lost or wrong: its volumes or its Kubernetes cluster are gone, or what is stored must go back to an earlier moment.

Do not use it in these cases:

- The cluster does not run, but its volumes are there. Repair the cluster; a restore throws away every change after the moment it goes back to.
- The running version is wrong and the data are right. Use [roll back](roll-back.md).
- The database is hosted outside the cluster (`services.postgres.mode: external`). Restore it as its provider describes.

**The restored database stays closed to the applications and to Temporal.** What was erased after the chosen moment is in it again, and nothing erases it a second time yet ([PG-19](../../../infra/kubernetes/platform/postgres/REQUIREMENTS.md#backup-and-restore)). This runbook therefore ends with the environment not serving anybody.

## Authority

A restore destroys the volumes that are there and creates a database. It needs the owner's authorization for this target, under [resource authority](../../../.agents/rules/decision-rights.md#resource-authority-and-live-operations).

## Impact

- Nobody can use the environment from step 1 on, and this runbook does not open it again.
- Every change after the chosen moment is lost. Without a chosen moment, what is lost is what was not archived, at most about 5 minutes by design. Neither that nor the duration was ever measured.
- The restored server reads the backups of the lost one and writes under a new name. Nothing removes the old backups from then on, so what they hold can stay longer than the [40 days](../../../infra/kubernetes/platform/postgres/REQUIREMENTS.md#bounds) (PG-20).
- The databases of Temporal are in the same backups and go back to the same moment.

## Preconditions

1. The target is named. Set these in the shell and use no other context. `ENV` is the name of the environment's values file, `CTX` its `kubeContext`, and `STORE` and `ENDPOINT` its `postgres.backup.destinationPath` and `postgres.backup.endpointURL`.

   ```sh
   ENV=<environment>; CTX=<its kubeContext>; STORE=<s3://bucket/path>; ENDPOINT=<https://host>
   OLD=postgres; NEW=postgres-$(date -u +%Y%m%d%H%M)
   ```

   `OLD` is the name that the lost server archived under: `postgres`, or the environment's `postgres.backup.serverName` if it has one. Write down `OLD` and `NEW`.

2. The backups are there, read with the credentials of the store:

   ```sh
   aws --endpoint-url "$ENDPOINT" s3 ls "$STORE/$OLD/base/"
   aws --endpoint-url "$ENDPOINT" s3 ls "$STORE/$OLD/wals/" --recursive | tail -n 3
   ```

   Expected: at least one folder named by the time of a full backup, and archived changes after it. For an environment whose store has no `endpointURL`, leave `--endpoint-url` out.

3. Nothing was ever archived under the new name. This prints nothing:

   ```sh
   aws --endpoint-url "$ENDPOINT" s3 ls "$STORE/$NEW/"
   ```

4. The moment is chosen, if the latest state is not wanted: RFC 3339 with its zone, for example `2027-01-02T03:04:05Z`. It is later than the first full backup of precondition 2 and earlier than the last change that was archived; a later one makes the recovery fail.

5. The checkout is clean, at a revision whose `postgres.majorVersion` is that of the lost server, and `helm version --short` begins with `v4.`.

6. The Kubernetes cluster runs, its namespaces exist and so do the Secrets of the database ([create the cluster](create-cluster.md#steps), steps 2 and 3, for Kind):

   ```sh
   kubectl --context "$CTX" -n postgres get secret postgres-game-migrate postgres-game-runtime postgres-backup-s3
   ```

   Where Temporal is in the cluster, `postgres-temporal` too. The logins get their passwords from these Secrets after the restore, so new ones work.

**Stop conditions.** Stop and escalate when a check fails or is ambiguous, when the backups of precondition 2 are missing, or when any command would act on another context.

## Steps

1. **Stop the applications.** Apply the applications with no replicas, as [deploy](deploy.md#steps) does for a drain, with the images that run, and wait as it says. Expected: no Web, API or Worker Pod remains. Repeating the step changes nothing. When the Kubernetes cluster is new and holds no applications, skip it.

2. **Say what to restore,** in the environment's values file `infra/kubernetes/environments/<environment>.yaml`, under `postgres`. Give `targetTime` only for a chosen moment.

   ```yaml
   postgres:
     backup:
       enabled: true
       destinationPath: <STORE>
       serverName: <NEW>
     restore:
       serverName: <OLD>
       targetTime: '<moment>'
   ```

   Then preview:

   ```sh
   cd infra/kubernetes
   helmfile --environment "$ENV" --selector name=base --selector name=cert-manager --selector name=cloudnative-pg --selector name=barman-cloud --selector name=postgres diff
   ```

   Expected: the cluster `postgres` is begun by `recovery` from `OLD` and archives under `NEW`, and the policy `postgres-consumers` names no application and no Temporal. Anything else: stop. Repeating the step changes nothing.

3. **Remove the lost database. Point of no return:** deleting the cluster deletes its volumes. First, where its server still answers, have it archive what it last wrote:

   ```sh
   kubectl --context "$CTX" -n postgres exec postgres-1 -c postgres -- psql -c 'SELECT pg_switch_wal()'
   ```

   Then delete it:

   ```sh
   kubectl --context "$CTX" -n postgres delete cluster.postgresql.cnpg.io postgres --ignore-not-found --wait
   kubectl --context "$CTX" -n postgres get pvc
   ```

   Expected: no claim of the cluster `postgres` remains. The backups in the store are untouched. Repeating the step changes nothing, unless step 4 has run: then it deletes the restored database.

4. **Create the database from the backups.**

   ```sh
   helmfile --environment "$ENV" --selector name=base --selector name=cert-manager --selector name=cloudnative-pg --selector name=barman-cloud --selector name=postgres sync
   kubectl --context "$CTX" -n postgres wait cluster.postgresql.cnpg.io/postgres --for=condition=Ready --timeout=3600s
   ```

   Expected: the condition is met. Repeating the step after a success changes nothing. While it waits, `kubectl --context "$CTX" -n postgres get pods` shows a recovery Pod; its log says why a recovery fails. `Expected empty archive` means that `NEW` was used before: choose another name and repeat steps 2 to 4. A message that the recovery ended before the target was reached means that the moment is later than the archive: choose an earlier one, or none, and repeat steps 2 to 4.

5. **Take a full backup of the restored database.** Without it, the new name has none until the next night.

   ```sh
   kubectl --context "$CTX" -n postgres delete backup.postgresql.cnpg.io postgres-after-restore --ignore-not-found
   kubectl --context "$CTX" -n postgres create -f - <<'YAML'
   apiVersion: postgresql.cnpg.io/v1
   kind: Backup
   metadata:
     name: postgres-after-restore
   spec:
     cluster:
       name: postgres
     method: plugin
     pluginConfiguration:
       name: barman-cloud.cloudnative-pg.io
   YAML
   kubectl --context "$CTX" -n postgres wait backup.postgresql.cnpg.io/postgres-after-restore --for=jsonpath='{.status.phase}'=completed --timeout=3600s
   ```

   Expected: the condition is met. Repeating the step takes another backup; the earlier one stays in the store.

6. **Keep the database closed, and keep the settings.** Commit the values file through a pull request before anything else is applied to this environment. Do not set `postgres.restore.open` or remove `postgres.restore`: either lets the applications into the database. Do not remove `postgres.backup.serverName`: without it the server writes into the old backups. Do not apply the applications with replicas. Repeating the step changes nothing.

## Verification

1. The server runs and is no longer recovering, and holds the databases:

   ```sh
   kubectl --context "$CTX" -n postgres exec postgres-1 -c postgres -- psql -c 'SELECT pg_is_in_recovery()' -c '\l'
   ```

   Expected: `f`, and `storyhand`, with Temporal in the cluster also `temporal` and `temporal_visibility`.

2. It archives under the new name:

   ```sh
   kubectl --context "$CTX" -n postgres get cluster.postgresql.cnpg.io postgres -o jsonpath='{.status.conditions[?(@.type=="ContinuousArchiving")].status}{"\n"}'
   aws --endpoint-url "$ENDPOINT" s3 ls "$STORE/$NEW/base/"
   ```

   Expected: `True`, and one backup.

3. It lets its runtime login in, and no application:

   ```sh
   helmfile --environment "$ENV" --selector name=postgres test
   kubectl --context "$CTX" -n postgres get networkpolicy postgres-consumers -o yaml
   ```

   Expected: the test succeeds, and the sources of the policy are the operator's namespace, the Pods of the cluster and the release test only.

## Back out

- **Before step 3:** take the settings of step 2 out of the values file and apply the applications with their replicas again, through [deploy](deploy.md).
- **After step 3:** the old volumes cannot be brought back. The old backups are unchanged: repeat steps 2 to 5 with another moment and another new name. Do not delete any backup.

## Escalation

Escalate to the owner when a precondition fails, the recovery fails twice, or a verification does not give its expected result. In every case, after step 4, report these to the owner: the environment serves nobody until erasures can be repeated (PG-19); paid calls made after the chosen moment are not reconciled (PG-22); and the backups under `OLD` are no longer pruned (PG-20), so the owner decides when they are deleted. Record `OLD`, `NEW`, the chosen moment, the commands and their results in the issue that authorized the restore. Never record a credential value.

**Exercised:** Not exercised
