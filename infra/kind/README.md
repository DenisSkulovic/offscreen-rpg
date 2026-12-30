# Kind cluster

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

A local Kubernetes cluster on the workstation that meets the cluster requirements of the [release definition](../kubernetes/README.md). It holds only the cluster: what runs in it is the release definition's Kind environment.

## Source map

| Path | Holds |
| --- | --- |
| `REQUIREMENTS.md` | What the cluster guarantees (`KND`) |
| `cluster.yaml` | The cluster: name, pinned node image, loopback binding, the Gateway port and the registry mirror |
| `registry.sh` | Starts the local registry and points the nodes at it |
| `secrets.sh` | Creates the Secrets the Kind environment of the release definition expects |
| `observability.sh` | Starts and stops the release instance of the [observability group](../platform/observability/dev/REQUIREMENTS.md), outside the cluster |
| `tests/cluster.test.ts` | Its specification tests; they inspect the configuration offline |

## Use

```sh
infra/kind/registry.sh start
kind create cluster --config infra/kind/cluster.yaml
infra/kind/registry.sh connect
infra/kind/observability.sh start
```

Images are pushed to `localhost:5001/storyhand-<name>` and deployed by digest. The release definition's Kind environment then deploys into the cluster; the application is at `https://storyhand.localhost`, with a certificate from the cluster's local CA. `kind delete cluster --name storyhand-local` deletes the cluster and everything in it; the registry and its images stay.

The last command starts the group that keeps the release's logs, metrics and traces: Grafana is at `http://127.0.0.1:3310`, with the login in `.env.observability.release` of this checkout. It is not part of the cluster, so it needs none of its memory and outlives it. The cluster runs without it too.

## Known gaps

- KND-4 remains an expected failure until the old Kind image loader under `infra/images/distribution/` and its callers are retired ([issue 176](https://github.com/DenisSkulovic/offscreen-rpg/issues/176)).
- `secrets.sh` gives the values to `kubectl` as arguments (KND-12), which other programs on the machine can read while it runs.

## Development

```sh
pnpm exec vitest run --project=unit infra/kind
```
