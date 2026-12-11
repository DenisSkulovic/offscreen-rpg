# Release definition

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

The Kubernetes desired state of the release environment, for any conforming cluster: upstream Helm charts and the application chart, composed by one Helmfile with one values file per environment. The local Kind cluster that runs it is a separate unit, [infra/kind](../kind/README.md).

## Source map

| Path | Holds |
| --- | --- |
| `REQUIREMENTS.md` | What the definition guarantees (`KUB`) |
| `tests/definition.test.mjs` | Its specification tests; they render the definition offline with `helmfile` |

## Known gaps

- The definition is not built yet. Today's release source is under [`infra/workloads/`](../workloads/README.md), [`infra/platform/`](../platform/) and [`infra/clusters/`](../clusters/README.md); conformance moves it here and retires the custom installers ([INFRA-REQ-01](../../work/open/component-requirements/infra-req-01-infrastructure-requirements/ISSUE.md)). Every `KUB` specification test is an expected failure until then.

## Development

```sh
node --test infra/kubernetes/tests/*.test.mjs
```
