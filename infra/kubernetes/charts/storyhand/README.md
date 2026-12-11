# Application chart

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

The Helm chart for Web, API, Worker and the migration Job in the [release definition](../../README.md).

## Source map

| Path | Holds |
| --- | --- |
| `REQUIREMENTS.md` | What the workloads guarantee (`WL`) |
| `tests/chart.test.mjs` | Its specification tests, rendered offline through the release definition |

## Known gaps

- Not built here yet: the chart is under [`infra/workloads/`](../../../workloads/README.md) until conformance moves it ([INFRA-REQ-01](../../../../work/open/component-requirements/infra-req-01-infrastructure-requirements/ISSUE.md)). There is no Worker workload.
