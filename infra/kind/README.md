# Kind cluster

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

A local Kubernetes cluster on the workstation that meets the cluster requirements of the [release definition](../kubernetes/README.md). It holds only the cluster: what runs in it is the release definition's Kind environment.

## Source map

| Path | Holds |
| --- | --- |
| `REQUIREMENTS.md` | What the cluster guarantees (`KND`) |
| `cluster.yaml` | The cluster: name, pinned node image, loopback binding, the Gateway port and the registry mirror |
| `registry.sh` | Starts the local registry and points the nodes at it |
| `objects.sh` | Starts, stops and checks the object store beside the cluster ([`compose.objects.release.yaml`](../../compose.objects.release.yaml)) |
| `secrets.sh` | Creates the Secrets the Kind environment of the release definition expects |
| `observability.sh` | Starts and stops the release instance of the [observability group](../platform/observability/dev/REQUIREMENTS.md), outside the cluster |
| `tests/cluster.test.ts` | Its specification tests that inspect the configuration offline |
| `tests/secrets.integration.ts` | Those of `secrets.sh`, with a stand-in for `kubectl` |
| `tests/objects.integration.ts` | Those of the object store: they start one of their own, which needs Docker |

## Use

```sh
infra/kind/registry.sh start
kind create cluster --config infra/kind/cluster.yaml
infra/kind/registry.sh connect
infra/kind/observability.sh start
infra/kind/objects.sh start
```

`secrets.sh` also makes the [users of the message broker](../kubernetes/platform/rabbitmq/README.md#users) and, for the API and the Worker's billing role, the address of each.

Images are pushed to `localhost:5001/storyhand-<name>` and deployed by digest. The release definition's Kind environment then deploys into the cluster; the application is at `https://storyhand.localhost`, with a certificate from the cluster's local CA. `kind delete cluster --name storyhand-local` deletes the cluster and everything in it; the registry and its images stay.

`observability.sh` starts the group that keeps the release's logs, metrics and traces: Grafana is at `http://127.0.0.1:3310`, with the login in `.env.observability.release` of this checkout. It is not part of the cluster, so it needs none of its memory and outlives it. The cluster runs without it too.

`objects.sh` starts the store where the Worker keeps pictures and Temporal's long texts, as S3 does for a hosted environment: one SeaweedFS container on the Docker network of Kind, where Pods reach it as `storyhand-objects:8333`, and on `127.0.0.1:8335`. The first start makes its keys, in `.env.objects.release`, `.env.objects.release.worker` and `.env.objects.release.api` of this checkout; `secrets.sh` makes the Secrets `object-storage-worker` and `object-storage-api` from the last two, so the store is started before it. It also makes `storyhand-worker`, whose writer route names the [model stand-in](../kubernetes/charts/storyhand/REQUIREMENTS.md#telling-stories) of the cluster: stories on Kind are written by a script, and nothing can cost money. `infra/kind/objects.sh check` shows that the store does what [object storage](../kubernetes/platform/object-storage/REQUIREMENTS.md) asks of one.

If one of those files is lost, or the store is started from another checkout, it gets new keys: `secrets.sh` then says that the Secret is out of date. Delete the Secrets `object-storage-worker` and `object-storage-api`, run `secrets.sh` again and restart the API and the Worker.

`secrets.sh` never replaces a Secret, so a `storyhand-worker` that an older revision made keeps its writer route. Give it the new one, leaving its other keys, and restart the two programs that read it:

```sh
routes=$(sed -n 's/^WRITER_ROUTES=//p' infra/kind/secrets.sh)
kubectl --context kind-storyhand-local -n storyhand patch secret storyhand-worker --type merge \
  -p "$(jq -cn --arg routes "$routes" '{stringData: {WRITER_ROUTES: $routes}}')"
kubectl --context kind-storyhand-local -n storyhand delete pod -l 'app.kubernetes.io/name in (api,worker)'
```

Do not delete that Secret for this: `secrets.sh` would make new payload keys, and what Temporal holds under the old ones could not be read any more.

## Known gaps

- KND-4 remains an expected failure until the old Kind image loader under `infra/images/distribution/` and its callers are retired ([issue 176](https://github.com/DenisSkulovic/offscreen-rpg/issues/176)).
- `secrets.sh` gives the values of the database and sign-in Secrets to `kubectl` as arguments (KND-12), which other programs on the machine can read while it runs.
- The store removes an expired text only because each object gets its lifetime when it is written. A changed period therefore holds for new texts alone, and no run has waited the days out to see one go.

## Development

```sh
pnpm exec vitest run --project=unit infra/kind
pnpm exec vitest run --project=integration infra/kind
```
