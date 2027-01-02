# Roll back a version

**Type:** runbook. **Environment:** [release](../../architecture/deployment.md#release). **Trigger:** the deployed Web, API and Worker version must be replaced by the previous one.

## Trigger

Use this runbook when the version that [deploy](deploy.md) rolled out fails its verification or misbehaves, and the previous version is compatible with the current schema.

Do not use it in these cases:

- The previous version cannot run on the migrated schema. Repair forward with a new build through [deploy](deploy.md).
- The database must be restored. Escalate.

## Authority

Rolling back is a live operation on the environment. It needs the owner's authorization for this target, under [resource authority](../../../.agents/rules/decision-rights.md#resource-authority-and-live-operations).

## Impact

The Web, API and Worker Pods are replaced by the previous version's images. Passages begun on the replaced Worker are finished by it. The schema and data do not change, and no migration is ever undone ([invariants](../../system/compatibility-and-delivery.md#invariants)): where the database holds later migrations than the previous version knows, its migration Job changes nothing, succeeds and says that the database is ahead ([schema changes](../../system/compatibility-and-delivery.md#schema-changes)). The Job refuses, and the applications are not replaced, when a migration that both know differs, and also when the previous image was built before the migration command accepted a database that is ahead. The Storytellers that the replaced version published stay, and are the ones offered to new stories; to take a text back, publish the earlier text under a higher `sourceSequence`. Duration: not measured.

## Preconditions

1. `helm version --short` begins with `v4.`. The previous digests are known: `helm --kube-context kind-storyhand-local -n storyhand history storyhand`, then `helm ... get values storyhand --revision <revision>` for the last revision that ran correctly. Set `API`, `WEB` and `WORKER` to its `images.api`, `images.web` and `images.worker`.
2. All three images are still in the registry: `docker pull localhost:5001/storyhand-api@$API` succeeds, and likewise for Web and the Worker.
3. The migrations applied since that version only added something (expand-only), as their review record confirms ([rollout](../../system/compatibility-and-delivery.md#rollout)). A person confirms this: the previous version cannot tell what a later migration did, and its migration Job succeeds either way.

4. Where the database is ahead, the previous image must itself accept that. This succeeds for the revision the API image was built from, which is its tag ([deploy](deploy.md#steps), step 1), and finds nothing for an image that refuses:

   ```sh
   git grep -l 'The database is ahead of this version' <revision> -- packages/foundation/db/src/migrations
   ```

5. The previous API image holds the built-in Storytellers and their command; without them the publication fails and nothing is replaced. This finds the file for an image that does:

   ```sh
   git grep -l 'content/storyteller' <revision> -- infra/images/Dockerfile.api
   ```

6. The API image holds the starter content, which the definition names (`starterContentDir`):

   ```sh
   docker run --rm localhost:5001/storyhand-api@$API ls content/starter
   ```

   Expected: `templates` (an earlier image also lists `releases.json`). An image built before it was added has no such folder, and its API would not start with the story settings. For that image, add `,starterContentDir=` to the values of both commands of step 1: the version then runs without the story routes.

Where the database was restored, the checkout keeps `postgres.restore` and `postgres.backup.serverName` ([restore the database](restore-database.md)): roll back images, never these values.

**Stop conditions.** Stop and escalate when the previous digests are unknown, an image is missing, an image has no built-in Storytellers (precondition 5), or compatibility is unproven.

## Steps

1. **Preview, then apply the previous version.**

   ```sh
   cd infra/kubernetes
   helmfile --environment kind --state-values-set images.api=$API,images.web=$WEB,images.worker=$WORKER diff
   helmfile --environment kind --state-values-set images.api=$API,images.web=$WEB,images.worker=$WORKER apply
   ```

   Expected: `diff` changes only the image references and the migration Job; `apply` reports every release deployed. Repeating the step after a success changes nothing. After a failed migration Job, repeating it with the same digests fails again and changes nothing. Keep the Job, its Pod and its log, and escalate, as for a [failed deploy](deploy.md#back-out).

## Verification

Run the verification of [deploy](deploy.md#verification), expecting the digests of step 1. The migration Job's log (step 2 there, with the digest of the previous API image) reads `The database is ahead of this version by <number> migration(s). Nothing was changed.` when the replaced version added migrations, and `Database migrations applied.` when it added none.

## Back out

Deploy the rolled-back version again through [deploy](deploy.md) from step 2, with its digests.

## Escalation

Escalate to the owner when the rollback fails, a Pod runs an unexpected digest, or the previous version shows schema errors. Record the digests and the observed state in the issue that authorized the rollback.

Restoring the database is not part of this runbook. Where Temporal's databases were restored into a rebuilt cluster, the new Worker Controller is refused, because Temporal still names the controller of the old cluster as the manager of the Worker deployment, and the Worker does not become current. With the owner's authorization for this target, free it:

```sh
kubectl --context kind-storyhand-local -n temporal exec deploy/temporal-admintools -- temporal worker deployment manager-identity unset --namespace storyhand --deployment-name storyhand/worker
```

This was not tried.

**Exercised:** [The run on Kind of 2026-12-30](https://github.com/DenisSkulovic/offscreen-rpg/issues/546)
