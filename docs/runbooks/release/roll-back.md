# Roll back a version

**Type:** runbook. **Environment:** [release](../../architecture/deployment.md#release). **Trigger:** the running Web and API version must be replaced by the previous one.

## Trigger

Use this runbook when the version that [deploy](deploy.md) rolled out fails its verification or misbehaves, and the previous Helm revision of `offscreen-app` is compatible with the current schema.

Do not use it in these cases:

- The previous version cannot run on the migrated schema. Repair forward with a new build through [deploy](deploy.md).
- The database must be restored. No procedure exists for that; escalate.

## Authority

Rolling back is a live operation on the release environment. It needs the owner's explicit authorization for this target, under [resource authority](../../../.agents/rules/decision-rights.md#resource-authority-and-live-operations).

## Impact

The Web and API Pods in `lab-edge` are replaced by the previous revision's images and values. Requests may fail while the Pods are replaced. The schema and data are not changed; a rollback never rewinds the database ([invariants](../../system/compatibility-and-delivery.md#invariants)). Duration: not measured.

## Preconditions

1. The release has a previous revision.

   ```sh
   helm --kube-context kind-offscreen-test -n lab-edge history offscreen-app
   ```

   Expected: at least two revisions. `<revision>` is the number of the last revision that ran correctly.

2. The previous images are still on the node. `<previous-build-id>` is the build identity of `<revision>`, read from the first command.

   ```sh
   helm --kube-context kind-offscreen-test -n lab-edge get values offscreen-app --revision <revision>
   docker exec offscreen-test-control-plane crictl images | grep "<previous-build-id>"
   ```

   Expected: both `offscreen-web` and `offscreen-api` with that identity.

3. The previous version is compatible with the current schema. The migrations applied since `<revision>` must be expand-only, which you can confirm in their review record. Old and new versions must run against the same schema ([rollout](../../system/compatibility-and-delivery.md#rollout)).

**Stop conditions.** Stop and escalate when there is no previous revision, when the images are missing, or when compatibility is unproven.

## Steps

1. **Roll back the release.**

   ```sh
   helm --kube-context kind-offscreen-test -n lab-edge rollback offscreen-app <revision> --wait --timeout 5m
   kubectl --context kind-offscreen-test -n lab-edge rollout status deploy/game-web deploy/game-api
   ```

   Expected: Helm reports the rollback succeeded, and both rollouts complete. Running the step again creates another revision with the same content.

## Verification

Run the verification of [deploy](deploy.md#verification). The expected image IDs are those of `<previous-build-id>`.

## Back out

Deploy the version that was rolled back again through [deploy](deploy.md), from step 5, with its build identity and values. No migration runs, because the schema already contains its migrations.

## Escalation

Escalate to the owner when the rollback fails, when a Pod runs an unexpected image, or when the previous version shows schema errors. Record the revisions, the image IDs and the observed state in the issue record that authorized the rollback.

**Exercised:** Not exercised
