# Workloads

Requirements: the target set is [application workloads](../kubernetes/charts/storyhand/REQUIREMENTS.md); this chart moves there in conformance.

The Helm chart that deploys the Web and API applications and the migration Job to the release environment ([`chart/`](chart/)); its source tests run with `pnpm workload:check`.

