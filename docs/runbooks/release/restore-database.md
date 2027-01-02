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
- The old volumes are kept until the restored database was checked (step 7). They hold what was erased, too.
- Every change after the chosen moment is lost. Without a chosen moment, what is lost is what was not archived, at most about 5 minutes by design. Neither that nor the duration was ever measured.
- The restored server reads the backups of the lost one and writes under a new name. Nothing removes the old backups from then on, so what they hold can stay longer than the [40 days](../../../infra/kubernetes/platform/postgres/REQUIREMENTS.md#bounds) (PG-20).
- The databases of Temporal are in the same backups and go back to the same moment.

## Preconditions

1. The target is named. Set these in the shell and use no other context. `ENV` is the name of the environment's values file, `CTX` its `kubeContext`, and `STORE` and `ENDPOINT` its `postgres.backup.destinationPath` and `postgres.backup.endpointURL`. The namespaces are those of the values (`namespaces`).

   ```sh
   ENV=<environment>; CTX=<its kubeContext>; STORE=<s3://bucket/path>; ENDPOINT=<https://host>
   APPS=storyhand; TEMPORAL=temporal; CONTROLLER=worker-controller
   OLD=postgres; NEW=postgres-$(date -u +%Y%m%d%H%M)
   ```

   `OLD` is the name that the lost server archived under: `postgres`, or the environment's `postgres.backup.serverName` if it has one. Write down `OLD` and `NEW`.

   The `aws` commands use the credentials of the store, which are the two keys of the Secret `postgres-backup-s3`: take them from where the environment keeps its secrets, or, while the Secret is there, from it. Do not print them.

   ```sh
   export AWS_ACCESS_KEY_ID="$(kubectl --context "$CTX" -n postgres get secret postgres-backup-s3 -o jsonpath='{.data.accessKeyId}' | base64 -d)"
   export AWS_SECRET_ACCESS_KEY="$(kubectl --context "$CTX" -n postgres get secret postgres-backup-s3 -o jsonpath='{.data.secretAccessKey}' | base64 -d)"
   ```

2. A full backup is there and is recorded as complete, and changes are archived after it:

   ```sh
   aws --endpoint-url "$ENDPOINT" s3 ls "$STORE/$OLD/base/"
   aws --endpoint-url "$ENDPOINT" s3 cp "$STORE/$OLD/base/<backup>/backup.info" - | grep -E '^(status|end_time)='
   aws --endpoint-url "$ENDPOINT" s3 ls "$STORE/$OLD/wals/" --recursive | sort | tail -n 3
   ```

   Expected: `status=DONE` and an `end_time` for the backup to restore from, and archived files newer than it. For an environment whose store has no `endpointURL`, leave `--endpoint-url` out.

3. Nothing was ever archived under the new name. This prints nothing:

   ```sh
   aws --endpoint-url "$ENDPOINT" s3 ls "$STORE/$NEW/"
   ```

4. The moment is chosen, if the latest state is not wanted: RFC 3339 with its zone, for example `2027-01-02T03:04:05Z`. It lies inside the recovery window: after the `end_time` of a complete backup of precondition 2, and before the upload time of the newest archived file. `aws s3 ls` prints that time in the zone of your computer: convert it. A moment outside makes the recovery fail.

5. The checkout is clean, at a revision whose `postgres.majorVersion` is that of the lost server, and `helm version --short` begins with `v4.`.

6. **The payload codec key is the old one.** Temporal's restored histories are encrypted with it, and a new key cannot read them. The Secret `storyhand-worker` holds it, in `PAYLOAD_CODEC_KEYS` ([what it is](../../../apps/worker/README.md)). In a new cluster, create its namespace and then that Secret, with all its keys and the old codec key as `current` or among `previous`, before any script runs that would invent one: on Kind, `infra/kind/secrets.sh` does when the Secret is missing, and leaves one that is there as it is. Without the old key, stop and escalate.

7. The Kubernetes cluster runs, its namespaces exist and so do the Secrets of the database:

   ```sh
   kubectl --context "$CTX" -n postgres get secret postgres-game-migrate postgres-game-runtime postgres-backup-s3
   ```

   Where Temporal is in the cluster, `postgres-temporal` too. The logins get their passwords from these Secrets after the restore, so new ones work. In a new Kubernetes cluster, make the namespaces and, after precondition 6, the other Secrets first ([create the cluster](create-cluster.md#steps), steps 2 and 3, for Kind). `postgres-backup-s3` is not made by any script: create it in the namespace `postgres`, with the keys `accessKeyId` and `secretAccessKey`, from where the environment keeps its secrets.

**Stop conditions.** Stop and escalate when a check fails or is ambiguous, when the backups of precondition 2 are missing, or when any command would act on another context.

## Steps

1. **Stop everything that uses the database.** An apply cannot do this without a database, so it is done by hand. In a new Kubernetes cluster without these workloads, skip it. First note what runs, for the way back:

   ```sh
   kubectl --context "$CTX" -n "$CONTROLLER" get deployment
   kubectl --context "$CTX" -n "$APPS" get deployment,cronjob
   kubectl --context "$CTX" -n "$TEMPORAL" get deployment
   ```

   Then stop the Worker Controller first, so that it puts no Worker back, and after it the applications, the scheduled jobs and Temporal:

   ```sh
   kubectl --context "$CTX" -n "$CONTROLLER" scale deployment --all --replicas=0
   kubectl --context "$CTX" -n "$APPS" scale deployment --all --replicas=0
   kubectl --context "$CTX" -n "$APPS" get cronjob -o name | xargs -r -I{} kubectl --context "$CTX" -n "$APPS" patch {} -p '{"spec":{"suspend":true}}'
   kubectl --context "$CTX" -n "$TEMPORAL" scale deployment --all --replicas=0
   kubectl --context "$CTX" -n "$APPS" get pods
   ```

   Expected, after at most a few minutes: no Pod of `$APPS` is `Running`. Repeating the step changes nothing.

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

3. **Archive what the old server last wrote, and keep its volumes.** Where the server answers:

   ```sh
   PRIMARY=$(kubectl --context "$CTX" -n postgres get pod -l cnpg.io/cluster=postgres,cnpg.io/instanceRole=primary -o name)
   SEGMENT=$(kubectl --context "$CTX" -n postgres exec "$PRIMARY" -c postgres -- psql -Atc "SELECT pg_walfile_name(pg_create_restore_point('before_restore'))")
   kubectl --context "$CTX" -n postgres exec "$PRIMARY" -c postgres -- psql -Atc 'SELECT pg_switch_wal()'
   for try in $(seq 60); do
     STATE=$(kubectl --context "$CTX" -n postgres exec "$PRIMARY" -c postgres -- psql -Atc "SELECT CASE WHEN last_archived_wal >= '${SEGMENT:?}' THEN 'archived' WHEN last_failed_time > coalesce(last_archived_time, '-infinity') THEN 'failed' ELSE 'waiting' END FROM pg_stat_archiver")
     [ "$STATE" != archived ] || break
     sleep 5
   done
   echo "$SEGMENT $STATE"
   ```

   Expected: `archived`. The restore point makes sure that there is something to archive, and the server tries again after a failure. With `failed` or `waiting` after 5 minutes, or without a segment name: stop and escalate, because what was written last is only on these volumes. Where the server does not answer, what it did not archive is not in the restore; the volumes are kept all the same.

   Then keep every volume of the cluster when its claim goes:

   ```sh
   VOLUMES=$(kubectl --context "$CTX" -n postgres get pvc -l cnpg.io/cluster=postgres -o jsonpath='{.items[*].spec.volumeName}')
   for volume in $VOLUMES; do
     kubectl --context "$CTX" patch pv "$volume" -p '{"spec":{"persistentVolumeReclaimPolicy":"Retain"}}'
   done
   kubectl --context "$CTX" get pv $VOLUMES -o custom-columns=NAME:.metadata.name,POLICY:.spec.persistentVolumeReclaimPolicy
   ```

   Expected: `Retain` for each. Write down the names. Stop and escalate if a volume cannot be set so. Repeating the step changes nothing. Where the volumes are already gone, there is nothing to keep.

4. **Remove the lost database.**

   ```sh
   kubectl --context "$CTX" -n postgres delete cluster.postgresql.cnpg.io postgres --ignore-not-found --wait
   kubectl --context "$CTX" -n postgres wait --for=delete pvc -l cnpg.io/cluster=postgres --timeout=600s
   kubectl --context "$CTX" -n postgres get pvc
   ```

   Expected: the wait is met, or finds nothing to wait for, and no claim of the cluster `postgres` remains. The volumes noted in step 3 are `Released`, and the backups in the store are untouched. Repeating the step changes nothing, unless step 5 has run: then it deletes the restored database.

5. **Create the database from the backups.**

   ```sh
   helmfile --environment "$ENV" --selector name=base --selector name=cert-manager --selector name=cloudnative-pg --selector name=barman-cloud --selector name=postgres sync
   kubectl --context "$CTX" -n postgres wait cluster.postgresql.cnpg.io/postgres --for=condition=Ready --timeout=3600s
   ```

   Expected: the condition is met. Repeating the step after a success changes nothing. While it waits, `kubectl --context "$CTX" -n postgres get pods` shows a recovery Pod; its log says why a recovery fails. `Expected empty archive` means that `NEW` was used before: choose another name and repeat steps 2, 4 and 5. A message that the recovery ended before the target was reached means that the moment is later than the archive: choose an earlier one, or none, and repeat steps 2, 4 and 5.

6. **Take a full backup of the restored database.** Without it, the new name has none until the next night.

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

7. **Remove the old volumes, only after the checks under [Verification](#verification) passed** and the owner agreed that the restored data are right. **Point of no return:** until here the old data are still on their volumes.

   ```sh
   for volume in <names noted in step 3>; do
     kubectl --context "$CTX" patch pv "$volume" -p '{"spec":{"persistentVolumeReclaimPolicy":"Delete"}}'
   done
   kubectl --context "$CTX" get pv
   ```

   Expected: none of the noted volumes is listed. One that stays is removed as its storage provides; escalate. Repeating the step reports that the volume is not found.

8. **Keep the database closed, and keep the settings.** Commit the values file through a pull request before anything else is applied to this environment. Do not set `postgres.restore.open` or remove `postgres.restore`: either lets the applications into the database, and an apply against the cluster refuses the removal. Never run `helm rollback` on the release `postgres`: it refuses nothing. Do not remove `postgres.backup.serverName`: without it the server writes into the old backups. Leave the workloads of step 1 stopped. Repeating the step changes nothing.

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

- **Before step 4:** the old database is there. Put the values file back as it was before step 2, set the volumes of step 3 back to `Delete` with the `patch` of step 7, give the Deployments of step 1 their noted replicas with `kubectl scale`, the controller last, and set `suspend` of each CronJob to `false`.
- **After step 4, before step 7:** the old data are on the kept volumes, and no command here attaches them to a cluster again; escalate to use them. The old backups are unchanged: repeat steps 2, 4 and 5 with another moment and another new name.
- **After step 7:** only the backups are left. Do not delete any of them.

## Escalation

Escalate to the owner when a precondition fails, a step says so, the recovery fails twice, or a verification does not give its expected result; do not delete anything further then. In every case, after step 5, report these to the owner: the environment serves nobody until erasures can be repeated (PG-19); paid calls made after the chosen moment are not reconciled (PG-22); and the backups under `OLD` are no longer pruned (PG-20), so the owner decides when they are deleted. Say which old volumes are still kept. Record `OLD`, `NEW`, the chosen moment, the commands and their results in the issue that authorized the restore. Never record a credential value.

**Exercised:** Not exercised
