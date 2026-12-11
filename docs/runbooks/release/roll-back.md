# Roll back a version

**Type:** runbook. **Environment:** [release](../../architecture/deployment.md#release). **Trigger:** the deployed Web and API version must be replaced by the previous one.

## Trigger

Use this runbook when the version that [deploy](deploy.md) rolled out fails its verification or misbehaves, and the previous version is compatible with the current schema.

Do not use it in these cases:

- The previous version cannot run on the migrated schema. Repair forward with a new build through [deploy](deploy.md).
- The database must be restored. Escalate.

## Authority

Rolling back is a live operation on the environment. It needs the owner's authorization for this target, under [resource authority](../../../.agents/rules/decision-rights.md#resource-authority-and-live-operations).

## Impact

The Web and API Pods are replaced by the previous version's images. The schema and data do not change: the previous API image's migration Job finds no pending migration ([invariants](../../system/compatibility-and-delivery.md#invariants)). Duration: not measured.

## Preconditions

1. The previous digests are known: `helm --kube-context kind-storyhand-local -n storyhand history storyhand`, then `helm ... get values storyhand --revision <revision>` for the last revision that ran correctly. Set `API` and `WEB` to its `images.api` and `images.web`.
2. Both images are still in the registry: `docker pull localhost:5001/storyhand-api@$API` succeeds, and likewise for Web.
3. The migrations applied since that version are expand-only, as their review record confirms ([rollout](../../system/compatibility-and-delivery.md#rollout)).

**Stop conditions.** Stop and escalate when the previous digests are unknown, an image is missing, or compatibility is unproven.

## Steps

1. **Preview, then apply the previous version.**

   ```sh
   cd infra/kubernetes
   helmfile --environment kind --state-values-set images.api=$API,images.web=$WEB diff
   helmfile --environment kind --state-values-set images.api=$API,images.web=$WEB apply
   ```

   Expected: `diff` changes only the image references and the migration Job; `apply` reports every release deployed. Repeating the step changes nothing.

## Verification

Run the verification of [deploy](deploy.md#verification), expecting the digests of step 1.

## Back out

Deploy the rolled-back version again through [deploy](deploy.md) from step 2, with its digests.

## Escalation

Escalate to the owner when the rollback fails, a Pod runs an unexpected digest, or the previous version shows schema errors. Record the digests and the observed state in the issue record that authorized the rollback.

**Exercised:** Not exercised
