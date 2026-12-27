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
| `tests/cluster.test.ts` | Its specification tests; they inspect the configuration offline |

## Use

```sh
infra/kind/registry.sh start
kind create cluster --config infra/kind/cluster.yaml
infra/kind/registry.sh connect
```

Images are pushed to `localhost:5001/storyhand-<name>` and deployed by digest. The release definition's Kind environment then deploys into the cluster; the application is at `https://storyhand.localhost:8443`, with a certificate from the cluster's local CA. `kind delete cluster --name storyhand-local` deletes the cluster and everything in it; the registry and its images stay.

## Known gaps

- KND-4 remains an expected failure until the old Kind image loader under `infra/images/distribution/` and its callers are retired ([INFRA-REQ-01](https://github.com/DenisSkulovic/offscreen-rpg/blob/bd9e61fc0827f7ebf261e61a33d7f1cb8e3be902/work/open/component-requirements/infra-req-01-infrastructure-requirements/ISSUE.md)).
- `secrets.sh` gives the values to `kubectl` as arguments (KND-12), which other programs on the machine can read while it runs.
- No telemetry export (KND-9) until the collector and the release instance of the observability group exist.

## Development

```sh
pnpm exec vitest run --project=unit infra/kind
```
