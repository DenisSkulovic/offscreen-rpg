# Kind cluster

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

A local Kubernetes cluster on the workstation that meets the cluster requirements of the [release definition](../kubernetes/README.md). It holds only the cluster: what runs in it is the release definition's Kind environment.

## Source map

| Path | Holds |
| --- | --- |
| `REQUIREMENTS.md` | What the cluster guarantees (`KND`) |
| `tests/cluster.test.mjs` | Its specification tests; they inspect the configuration offline |

## Known gaps

- The cluster is not built yet. Today's Kind definitions are in [`infra/clusters/`](../clusters/README.md); conformance replaces them with one configuration and a local registry ([INFRA-REQ-01](../../work/open/component-requirements/infra-req-01-infrastructure-requirements/ISSUE.md)). Every `KND` specification test is an expected failure until then.

## Development

```sh
node --test infra/kind/tests/*.test.mjs
```
