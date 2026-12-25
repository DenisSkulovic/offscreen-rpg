# Chaos controller

Preflight, deterministic target planning and one controlled Pod deletion on the disposable toolkit Kind cluster `offscreen-release`. **Plan mode is the default** and does not create, delete or change cluster resources. Which fault scenarios this serves is in the [capability catalog](../CAPABILITIES.md).

## Safety

- kubectl always uses `--context kind-offscreen-release` (see `infra/clusters/kind/release/lib.sh`).
- Plan mode forbids `delete`, `exec`, `apply`, `scale` and related mutating verbs.
- Execute mode performs at most one graceful Pod deletion, never forced, and never scales, deletes a StatefulSet or a namespace. It requires `--max-events 1`, `--confirm-run-id` equal to `--run-id`, `--confirm-pod-uid` equal to the planned Pod, a fresh passing preflight, and an eligibility proof report.
- The controller never switches the kubectl context and never creates or deletes a Kind cluster.
- Cluster identity is the `kube-system` namespace UID. An eligible Pod must resolve **Pod → ReplicaSet → Deployment** by live controller UIDs, be in an approved application namespace, and carry the exact pinned image digest in `containerStatuses[].imageID`. The Deployment's template image must equal the release ref's exact `imageRef`, and its **live Pod-template** label must opt in. A local JSON eligibility label alone grants nothing.

## Command grammar

From the repository root:

```bash
node infra/verification/chaos/controller.mjs \
  --mode plan \
  --run-id <safe-id> \
  --seed <seed> \
  --release-ref <path-to-release-ref.json> \
  [--max-events N]

node infra/verification/chaos/controller.mjs \
  --mode execute \
  --run-id <id> --confirm-run-id <same id> \
  --confirm-pod-uid <planned pod uid> \
  --seed <seed> --release-ref <path-to-release-ref.json>
```

| Flag                | Default          | Meaning                                                    |
| ------------------- | ---------------- | ---------------------------------------------------------- |
| `--mode plan`       | yes              | Read-only preflight and a sanitized plan JSON on stdout    |
| `--mode execute`, `--execute` | —      | One graceful Pod deletion after full confirmation          |
| `--dry-run`         | implicit in plan | No side effects                                            |
| `--run-id`          | required         | Lowercase alphanumeric and hyphen, 2–64 characters         |
| `--seed`            | required         | Deterministic input to `selectTarget` in `selector.mjs`    |
| `--release-ref`     | required         | JSON file listing the pinned Deployment owners and digests |
| `--max-events`      | `1`              | Upper bound recorded on the plan; execute requires `1`     |

## Release ref shape

```json
{
  "schema": "offscreen.chaos-release-ref.v1",
  "releaseOwners": [
    {
      "namespace": "<approved namespace>",
      "name": "<deployment name>",
      "uid": "<deployment-uid>",
      "kind": "Deployment",
      "imageRef": "<image>:<tag>",
      "imageDigest": "sha256:<64-hex>",
      "labels": { "offscreen.rpg/chaos-eligible": "true" }
    }
  ]
}
```

## Preflight checks (fail closed)

1. Safe `runId`, seed and `max-events`
2. No conflicting operator at `/tmp/offscreen-k8s-cluster.lock`
3. `MemAvailable` ≥ 4 GiB (as in `lib.sh`)
4. The current kubectl context is exactly `kind-offscreen-release`
5. `kind get clusters` lists `offscreen-release`
6. Cluster UID from `kube-system` metadata
7. Release ref owners match the live Deployment UID, exact image tag and template eligibility label
8. Pod → ReplicaSet → Deployment ownership resolves against live UIDs, and the Pod `imageID` matches the pinned digest
9. Pod snapshot and selector give one stable target

## Plan output

stdout is a single JSON object with schema `offscreen.chaos-plan.v1`:

- `status: "planned"` with `target.podUid`, cluster metadata and `preflight.mutatingInvocations: 0`
- `status: "refused"` with `reason` and `detail` when any check fails

## Tests

The unit tests mock kubectl and kind; no cluster is needed:

```bash
pnpm exec vitest run infra/verification/chaos/test/*.test.mjs
```

## Known gaps

- The approved application namespaces in `preflight.mjs` (`lab-edge`, `lab-workers`, `lab-authority`) and the eligibility proof that execute mode reads (`release-acceptance/turn03/`) do not match any workload the current chart deploys, so execute mode has no eligible target today.
