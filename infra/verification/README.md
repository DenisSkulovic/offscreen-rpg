# Infrastructure verification

Requirements: none of its own. Per-release `helm test` checks and one end-to-end smoke check ([release definition](../kubernetes/REQUIREMENTS.md), KUB-19) replace it, and conformance retires it.

Runs the infrastructure source and diagnostic suites (`pnpm infra:verify`) and writes their reports. The scenarios it covers are listed in the [capability catalog](CAPABILITIES.md).

