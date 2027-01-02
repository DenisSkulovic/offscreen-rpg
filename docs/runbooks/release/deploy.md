# Deploy a version

**Type:** runbook. **Environment:** [release](../../architecture/deployment.md#release). **Trigger:** a reviewed source revision must run as the deployed version.

## Trigger

Use this runbook when a reviewed revision is due to run in an environment of the [release definition](../../../infra/kubernetes/README.md), as the first deployment or an upgrade. The commands name the Kind environment (`kind`, context `kind-storyhand-local`, registry `localhost:5001`); another environment uses its own values file and registry.

Do not use it in these cases:

- The cluster does not exist yet. Use [create the cluster](create-cluster.md) first.
- The deployed version must be withdrawn. Use [roll back](roll-back.md).

## Authority

Deployment is a live operation on the environment and applies schema migrations. It needs the owner's authorization for this target, under [resource authority](../../../.agents/rules/decision-rights.md#resource-authority-and-live-operations).

## Impact

- Builds the images and pushes them to the environment's registry.
- Applies the build's pending schema migrations as the `storyhand-migration` release, before any application changes. Applied migrations cannot be undone ([schema changes](../../system/compatibility-and-delivery.md#schema-changes)).
- Publishes the built-in Storytellers of the revision, before any application changes. A published release of a Storyteller is not taken back.
- Replaces the Web and API Pods one at a time; a ready Pod is removed only after its replacement is ready. A new Worker starts beside the one before, which stays until the passages begun on it have ended.
- On the first deployment, also installs the platform services. Duration: not measured.

## Preconditions

1. The cluster exists and its Secrets exist ([create the cluster](create-cluster.md)).

   ```sh
   kubectl --context kind-storyhand-local -n storyhand get secret postgres-game-runtime postgres-game-migrate storyhand-authn storyhand-worker object-storage-worker object-storage-api
   ```

   Expected: all six listed. Where Temporal and Redis are in the cluster, their logins exist too:

   ```sh
   kubectl --context kind-storyhand-local -n postgres get secret postgres-temporal
   kubectl --context kind-storyhand-local -n temporal get secret postgres-temporal
   kubectl --context kind-storyhand-local -n redis get secret redis-users
   kubectl --context kind-storyhand-local -n storyhand get secret redis-api redis-worker
   ```

   Where RabbitMQ is in the cluster, as on Kind, its Secrets exist too:

   ```sh
   kubectl --context kind-storyhand-local -n rabbitmq get secret rabbitmq-definitions-users
   kubectl --context kind-storyhand-local -n storyhand get secret rabbitmq-api rabbitmq-billing-worker
   ```

   If one is missing, the broker does not start: apply `base` and run `secrets.sh` ([steps 2 and 3](create-cluster.md#steps)) before the deployment.

   If one is missing, [create the namespaces and Secrets](create-cluster.md#steps) first (its steps 2 and 3 leave existing ones as they are). Without the login, `apply` waits 10 minutes for Temporal's databases and then fails.

   Where billing is on (`billing.enabled`), Stripe's Secret exists too, which `secrets.sh` does not make:

   ```sh
   kubectl --context kind-storyhand-local -n storyhand get secret storyhand-billing
   ```

2. The checkout is clean and at the reviewed revision: `git status --short` prints nothing. `helm version --short` begins with `v4.`: a release that Helm 4 installed is not updated with Helm 3.

3. The migrations the build adds are reviewed and compatible with the running version, which keeps running during and after the migration ([rollout](../../system/compatibility-and-delivery.md#rollout)). `<deployed>` is the revision that runs now; an older one still has the migrations in the first of the two folders, and they then show as renamed.

   ```sh
   git diff -M <deployed> HEAD -- packages/foundation/db/migrations tools/db-migrations/migrations
   ```

   If a migration is not compatible with the running version, drain first (step 3).

   When the database holds migrations that this revision lacks (the `diff` shows them as deleted), stop: the migration Job does not refuse such a revision, it succeeds and the older applications are rolled out. Bringing an earlier version back is [roll back](roll-back.md), with its check that the later migrations only added something.

A database that was restored keeps `postgres.restore` and `postgres.backup.serverName` in the environment's values ([restore the database](restore-database.md)): deploy no checkout that lacks them.

**Stop conditions.** Stop and escalate if any check fails or is ambiguous, or when `diff` shows a change to a release this runbook does not expect.

## Steps

1. **Build and push the images**, from the repository root. Record the digests.

   ```sh
   pnpm -s images:publish localhost:5001
   ```

   Expected: one line `<name> sha256:<digest>` for each of `api`, `web` and `worker`. Set `API=sha256:<api digest>`, `WEB=sha256:<web digest>` and `WORKER=sha256:<worker digest>`. A line `<name>: build failed` or `push failed` means that no digest exists for that image: stop.

2. **Preview.** The first time on a workstation, install the Helm plugin `helmfile diff` and `apply` use (a plugin installed under Helm 3 keeps working). Helm 4 checks its signature against the publisher's key, which the second line names; with any other key the installation fails:

   ```sh
   key=$(mktemp -d); curl -fsSL https://github.com/databus23.gpg | gpg --homedir "$key" --import
   gpg --homedir "$key" --export C5645EF47482257A1F806D2BEA17A2A206AFF8CD > "$key/pubring.gpg"
   helm plugin install https://github.com/databus23/helm-diff/releases/download/v3.15.16/diff-3.15.16-linux-amd64.tgz --keyring "$key/pubring.gpg"
   ```

   An environment whose Worker is still a plain Deployment needs the kinds of the Worker Controller before the preview, and nobody may be writing at this one `apply`, because it removes that Deployment at once:

   ```sh
   cd infra/kubernetes
   helmfile --environment kind --selector name=worker-controller-crds apply
   ```

   Then preview:

   ```sh
   cd infra/kubernetes
   helmfile --environment kind --state-values-set images.api=$API,images.web=$WEB,images.worker=$WORKER diff
   ```

   Expected: the image references change, a new migration Job `migrate-<first 12 digest characters>` appears and replaces the previous one, and nothing else changes unless the reviewed revision changed the definition.

3. **Drain, only for a migration incompatible with the running version.**

   ```sh
   helmfile --environment kind --state-values-set images.api=<running api>,images.web=<running web>,images.worker=<running worker>,replicas.web=0,replicas.api=0,replicas.worker=0 --selector name=storyhand apply
   ```

   This ends every passage being written and every Worker build, the ones still finishing work too. The command returns before the Worker's resources are gone, because the controller first takes the Worker out of Temporal. Wait for them, before step 4 or any other apply:

   ```sh
   kubectl --context kind-storyhand-local -n storyhand wait --for=delete workerdeployments.temporal.io/worker connections.temporal.io/temporal --timeout=900s
   ```

   When the wait fails, stop and escalate: an apply now can leave no Worker. To run an environment without a Worker for good, apply this selection, wait as above, and only then apply everything: the controller and its kinds must not go while these resources are there.

   Expected: no Web, API or Worker Pod remains. The service is unavailable until step 4 completes. The step fails when the running API image was built before it held the built-in Storytellers ([roll back](roll-back.md#preconditions), precondition 5); stop and escalate then.

4. **Apply.** **Point of no return:** the migration Job.

   ```sh
   helmfile --environment kind --state-values-set images.api=$API,images.web=$WEB,images.worker=$WORKER apply
   ```

   Expected: every release reports deployed. The migration Job completed, then the publication of the built-in Storytellers, before the applications changed. Repeating the step after a success changes nothing. A field that somebody changed by hand in the cluster can make it fail with a conflict; undo that change first. The step ends when the new Worker is current in Temporal. When the applications fail to start, or the new Worker does not become current, the step puts them back to the version before and reports the failure. After a drain the version before is the drained one, so nothing runs until a repeated step succeeds. When Helmfile names the `postsync` hook, nothing was put back: do not take the success of a repeated apply for repair, because it changes and checks nothing. Read `kubectl --context kind-storyhand-local -n storyhand get workerdeployment worker`, remove the cause and run `helmfile --environment kind --selector name=storyhand` with the same values and `sync`. When the publication fails, `apply` fails and the applications are not changed; read `kubectl --context kind-storyhand-local -n storyhand logs job/storyteller-publication`, remove the cause and repeat the step. After a failed migration, repeating it with the same digests fails again and changes nothing. Take the [way back](#back-out).

## Verification

1. The Pods run the recorded digests and are ready.

   ```sh
   kubectl --context kind-storyhand-local -n storyhand get pods -o jsonpath='{range .items[*]}{.metadata.name} {.status.containerStatuses[0].imageID} {.status.containerStatuses[0].ready}{"\n"}{end}'
   ```

   Expected: Web, API and Worker Pods with the digests of step 1, `true`, and one completed migration Pod. Until the passages begun before have ended, at most 30 minutes, Pods of the earlier Worker are listed too.

   ```sh
   kubectl --context kind-storyhand-local -n storyhand get workerdeployment worker
   ```

   Expected: `Current` and `Target` show the same build.

2. The migration applied the build's migrations.

   ```sh
   kubectl --context kind-storyhand-local -n storyhand logs job/migrate-${API:7:12}
   ```

   Expected: `Database migrations applied.`, also when none was pending. `The database is ahead of this version by <number> migration(s). Nothing was changed.` means that an older version was deployed: stop and check.

3. The built-in Storytellers of the revision are published.

   ```sh
   kubectl --context kind-storyhand-local -n storyhand logs job/storyteller-publication
   ```

   Expected: one line for each folder of `content/storyteller/profiles`, `<key> published revision=…` or, for one that was there already, `<key> replayed revision=…`.

4. The Gateway serves the version over HTTPS and redirects HTTP. The local CA is not trusted by the workstation, hence `--insecure` here.

   ```sh
   curl -sS --insecure -o /dev/null -w '%{http_code}\n' https://storyhand.localhost/
   curl -sS --insecure -o /dev/null -w '%{http_code}\n' https://storyhand.localhost/api/me
   ```

   Expected: `200` from Web, then `401` from the API (no session), which shows `/api` reaches the API.

5. The database and Redis let their users in: `helmfile --environment kind --selector name=postgres --selector name=redis test`. The API reaches Redis: `kubectl --context kind-storyhand-local -n storyhand logs -l app.kubernetes.io/name=api --tail=200 | grep "redis commands connection"` prints no `"report":"rejected"`.

6. The broker runs its current definition and takes a message:

   ```sh
   kubectl --context kind-storyhand-local -n rabbitmq rollout status statefulset/rabbitmq-server
   helmfile --environment kind --selector name=rabbitmq test
   ```

   Expected: the rollout is complete and the test succeeds. After a change of the broker, `apply` can end before its operator has begun the rollout, so this is checked here.

7. The queues of payment events:

   ```sh
   kubectl --context kind-storyhand-local -n rabbitmq exec rabbitmq-server-0 -c rabbitmq -- rabbitmqctl list_queues -p billing name messages consumers
   ```

   Expected: `billing.stripe-events.dead` holds `0` messages. Where billing is on, `billing.stripe-events` has a consumer for each Worker Pod of the role `billing`, and may be empty; where it is off, it has none.

   A message in `billing.stripe-events.dead` is one that failed at every delivery or was malformed, never a lost event: the event is stored before its id is sent, and the [billing repair](../../../infra/kubernetes/charts/storyhand/README.md#the-billing-repair) works from the stored rows. Do not publish it again. Find out why it failed: the Worker's records `activity started` and `activity failed` name the event id, the first alone when the Worker died over it, and a message without a readable id leaves `rabbitmq message rejected`. Several at once point to the database refusing writes while it still answers. The broker drops a failed message after 14 days.

## Back out

- **Before step 4:** nothing has changed except images in the registry.
- **After step 4:** the schema is never rewound. If the applications fail, either repair forward with a new build through this runbook, or, if the previous version is compatible with the migrated schema, [roll back](roll-back.md). Never remove a release, delete the cluster or reset the database to back out.
- **The migration Job failed or its outcome is unknown:** the applications were not changed. Keep the Job, its Pod and its logs, and save the log now, because the cluster deletes the Job after 7 days; the Job is never retried. Escalate. A new attempt is a new image digest, after the outcome is reconciled against the migration ledger.

## Escalation

Escalate to the owner, and for a migration to the [`@offscreen/db`](../../../packages/foundation/db/README.md) maintainer, when the migration fails or ends in an unknown state, a Pod runs an unexpected digest, or health does not return `200`. Record the digests, the `diff`, the observed state and the commands run in the issue that authorized the deployment. Never record a credential value.

**Exercised:** [The run on Kind of 2026-12-30](https://github.com/DenisSkulovic/offscreen-rpg/issues/546)
